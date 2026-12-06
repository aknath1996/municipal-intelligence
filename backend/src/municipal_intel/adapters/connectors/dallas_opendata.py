"""
Dallas OpenData (Socrata) connector — verified against the live API.

Dataset: "Building Permits", City of Dallas
  https://www.dallasopendata.com/Services/Building-Permits/e7gq-4sah
  SODA resource: https://www.dallasopendata.com/resource/e7gq-4sah.json

Schema verified live on 2026-12-05 via `$select=distinct permit_type` and a
sample row fetch (see docs/METRO_PIVOT.md for the raw responses). Fields:
permit_number, permit_type, issued_date, mapsco, contractor, value, area,
work_description, land_use, street_address, zip_code.

IMPORTANT — coverage caveat: this dataset only covers permits issued by the
City of Dallas itself, not the other ~30 municipalities in Dallas County
(Carrollton, Irving, Garland, Plano, etc.). Each would need its own verified
connector/config entry before "Dallas County" coverage is accurate. See
docs/METRO_PIVOT.md.

IMPORTANT — `issued_date` is a Socrata *text* column in MM/DD/YY format.
Ordering it as text is not chronological across months or years. We query
one month/year window at a time, constrain the two-digit year explicitly,
paginate each result set, and still verify the parsed dates in Python.
"""

import os
import re
from calendar import monthrange
from datetime import date, datetime, timezone
from typing import Optional

import httpx

from municipal_intel.adapters.connectors.http import PoliteHttpClient
from municipal_intel.domain.errors import PortalError
from municipal_intel.domain.models import PermitFiling, PermitSourceSystem
from municipal_intel.engine.address_normalizer import normalize_address
from municipal_intel.engine.permit_status import status_from_hold_note

DATASET_URL = "https://www.dallasopendata.com/resource/e7gq-4sah.json"
DATASET_PAGE_URL = "https://www.dallasopendata.com/Services/Building-Permits/e7gq-4sah"

# A few rows carry the city in street_address ("125 N ADAMS AVE, Dallas, TX").
_CITY_SUFFIX = re.compile(r",?\s*DALLAS\s*,?\s*TX\b.*$", re.IGNORECASE)

# Older contractor values append a street address and phone number
# ("ACME LLC 5402 HARBOR TOWN DR, DALLAS, TX 75287 (469) 393-1300"). Keep only
# the business name (data minimization; see docs/ARCHITECTURE.md, Legal & compliance).
_CONTRACTOR_CONTACT = re.compile(r"\s+(?:\d{1,6}\s+[A-Za-z]|\(?\d{3}\)?[\s.-]*\d{3}[\s.-]\d{4}).*$")


def business_name_only(raw: Optional[str]) -> Optional[str]:
    if not raw or not raw.strip():
        return None
    name = _CONTRACTOR_CONTACT.sub("", raw.strip()).strip(" ,;-")
    return name or None

# Verified exact permit_type strings (2026-12-05) that represent the base
# commercial building/structural permit a trade job hangs off of.
_BUILDING_PERMIT_TYPES = {
    "Building (BU) Commercial  Addition",
    "Building (BU) Commercial  Alteration",
    "Building (BU) Commercial  Finish Out",
    "Building (BU) Commercial  New Construction",
    "Building (BU) Commercial  Reconstruction",
    "Building (BU) Commercial  Renovation",
    "Commercial Alteration Addition Permit",
    "Commercial New Construction Permit",
    "Commercial Accessory Structure Permit",
}

# Verified exact permit_type strings mapped to a TradeVertical tag.
# Only unambiguous, exact matches are classified — never inferred.
_TRADE_PERMIT_TYPES: dict[str, str] = {
    "Commercial Mechanical Permit": "COMMERCIAL_HVAC",
    "Mechanical (ME) Commercial  Alteration": "COMMERCIAL_HVAC",
    "Mechanical (ME) Commercial  Renovation": "COMMERCIAL_HVAC",
    "Commercial Electrical Permit": "ELECTRICAL_UPGRADE",
    "Electrical (EL) Commercial  Alteration": "ELECTRICAL_UPGRADE",
    "Electrical (EL) Commercial  Renovation": "ELECTRICAL_UPGRADE",
    "Electrical (EW) Commercial  Alteration": "ELECTRICAL_UPGRADE",
    "Electrical (EW) Commercial  Reconstruction": "ELECTRICAL_UPGRADE",
    "Electrical (EW) Commercial  Renovation": "ELECTRICAL_UPGRADE",
    "Commercial Plumbing Permit": "PLUMBING",
    "Plumbing (PL) Commercial  Alteration": "PLUMBING",
    "Plumbing (PL) Commercial  Reconstruction": "PLUMBING",
    "Plumbing (PL) Commercial  Renovation": "PLUMBING",
    "Commercial Roofing Permit": "ROOFING",
}


def classify_permit_type(permit_type_raw: str) -> tuple[Optional[str], bool]:
    """
    Returns (trade_or_None, is_building_permit) for a verbatim permit_type
    string. Unknown permit types return (None, False) rather than a guess.
    """
    is_building_permit = permit_type_raw in _BUILDING_PERMIT_TYPES
    trade = _TRADE_PERMIT_TYPES.get(permit_type_raw)
    return trade, is_building_permit


def _parse_issued_date(raw: str) -> Optional[datetime]:
    try:
        return datetime.strptime(raw.strip(), "%m/%d/%y").replace(tzinfo=timezone.utc)
    except (ValueError, AttributeError):
        return None


def _parse_float(raw: object) -> Optional[float]:
    try:
        if raw is None or raw == "":
            return None
        return float(raw)
    except (ValueError, TypeError):
        return None


def _month_windows(since: date, through: date) -> list[tuple[date, date]]:
    """Split an inclusive date range into month/year-safe string ranges."""
    windows = []
    start = since
    while start <= through:
        month_end = date(start.year, start.month, monthrange(start.year, start.month)[1])
        end = min(month_end, through)
        windows.append((start, end))
        if end == through:
            break
        if end.month == 12:
            start = date(end.year + 1, 1, 1)
        else:
            start = date(end.year, end.month + 1, 1)
    return windows


class DallasOpenDataConnector:
    """Implements domain.ports.PermitDataSource for the City of Dallas."""

    def __init__(
        self,
        client: Optional[httpx.Client] = None,
        page_size: int = 5000,
        app_token: Optional[str] = None,
        min_area_sqft_when_value_missing: Optional[float] = None,
    ):
        if page_size < 1:
            raise ValueError("page_size must be greater than zero")
        self._client = client or PoliteHttpClient(min_interval_seconds=1.0)
        self._owns_client = client is None
        self.page_size = page_size
        # Socrata throttles token-less requests from a shared per-IP pool; a free app
        # token gives us our own quota. Sent only as a header over HTTPS, never logged.
        self.app_token = app_token if app_token is not None else os.environ.get("SOCRATA_APP_TOKEN")
        # Dallas leaves `value` blank on ~99% of base building permits (verified
        # 2026-12-05: 361 of 364 in Nov 2026) but fills `area`, so size stands in.
        self.min_area_sqft_when_value_missing = min_area_sqft_when_value_missing

    def _meets_size_threshold(
        self, valuation: Optional[float], area: Optional[float], min_valuation_usd: Optional[float]
    ) -> bool:
        if min_valuation_usd is None:
            return True
        if valuation:
            return valuation >= min_valuation_usd
        min_area = self.min_area_sqft_when_value_missing
        return min_area is not None and area is not None and area >= min_area

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def _get_rows(self, where: str) -> list[dict]:
        headers = {"X-App-Token": self.app_token} if self.app_token else {}
        rows: list[dict] = []
        offset = 0
        while True:
            params = {
                "$where": where,
                "$order": "permit_number ASC",
                "$limit": str(self.page_size),
                "$offset": str(offset),
            }
            try:
                response = self._client.get(DATASET_URL, params=params, headers=headers)
                if response.status_code == 403 and self.app_token:
                    raise PortalError(
                        "Dallas OpenData rejected SOCRATA_APP_TOKEN (HTTP 403). Use the "
                        "'App Token' value from your Socrata developer settings, not the "
                        "secret token or API key ID, or remove the setting to run without one."
                    )
                response.raise_for_status()
                page = response.json()
            except httpx.HTTPError as exc:
                raise PortalError(f"Dallas OpenData request failed: {exc}") from exc
            except ValueError as exc:
                raise PortalError(f"Dallas OpenData returned invalid JSON: {exc}") from exc

            if not isinstance(page, list) or not all(isinstance(row, dict) for row in page):
                raise PortalError("Dallas OpenData returned an unexpected JSON response shape")

            rows.extend(page)
            if len(page) < self.page_size:
                return rows
            offset += self.page_size

    def _to_filing(self, row: dict) -> Optional[PermitFiling]:
        filed_date = _parse_issued_date(row.get("issued_date", ""))
        permit_number = row.get("permit_number", "")
        if filed_date is None or not permit_number:
            return None
        permit_type_raw = row.get("permit_type", "")
        trade, is_building_permit = classify_permit_type(permit_type_raw)
        street_address = _CITY_SUFFIX.sub("", row.get("street_address") or "").strip()
        work_description = row.get("work_description") or None
        return PermitFiling(
            filing_id=f"{PermitSourceSystem.DALLAS_OPENDATA.value}:{permit_number}",
            source=PermitSourceSystem.DALLAS_OPENDATA,
            external_permit_number=permit_number,
            permit_type_raw=permit_type_raw,
            trade=trade,
            is_building_permit=is_building_permit,
            status=status_from_hold_note(work_description),
            filed_date=filed_date,
            raw_street_address=street_address,
            normalized_address_key=normalize_address(street_address),
            city="Dallas",
            state="TX",
            zip_code=row.get("zip_code"),
            valuation_usd=_parse_float(row.get("value")),
            area_sqft=_parse_float(row.get("area")),
            contractor_raw=business_name_only(row.get("contractor")),
            work_description=work_description,
            source_url=DATASET_PAGE_URL,
        )

    def fetch_permits(
        self,
        since: date,
        zip_codes: Optional[list[str]] = None,
        min_valuation_usd: Optional[float] = None,
    ) -> list[PermitFiling]:
        today = date.today()
        if since > today:
            return []

        rows = []
        for window_start, window_end in _month_windows(since, today):
            year_suffix = window_start.strftime("%y")
            start_text = window_start.strftime("%m/%d/%y")
            end_text = window_end.strftime("%m/%d/%y")
            rows.extend(self._get_rows(
                "upper(permit_type) like '%COMMERCIAL%' "
                f"AND issued_date like '%/{year_suffix}' "
                f"AND issued_date >= '{start_text}' "
                f"AND issued_date <= '{end_text}'"
            ))

        zip_set = set(zip_codes) if zip_codes else None
        filings: list[PermitFiling] = []
        for row in rows:
            filing = self._to_filing(row)
            if filing is None or not since <= filing.filed_date.date() <= today:
                continue
            if zip_set is not None and filing.zip_code not in zip_set:
                continue
            if filing.is_building_permit and not self._meets_size_threshold(
                filing.valuation_usd, filing.area_sqft, min_valuation_usd
            ):
                continue
            filings.append(filing)
        return filings

    def recheck(self, filings: list[PermitFiling]) -> list[PermitFiling]:
        """Current rows for stored filings by permit number (Dallas has no status; hold notes can change)."""
        wanted = {f.filing_id for f in filings}
        numbers = sorted({f.external_permit_number for f in filings})
        rows: list[dict] = []
        for start in range(0, len(numbers), 50):
            quoted = ", ".join("'" + n.replace("'", "''") + "'" for n in numbers[start : start + 50])
            rows.extend(self._get_rows(f"permit_number in ({quoted})"))
        rechecked = (self._to_filing(row) for row in rows)
        return [f for f in rechecked if f is not None and f.filing_id in wanted]
