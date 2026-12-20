"""
Config-driven connector for city permit data published as a single CKAN
CSV resource (e.g. San Antonio's "Permits Issued" extract on
data.sanantonio.gov, which includes separate Mechanical/Electrical/Plumbing
trade permits alongside commercial building permits).

Unlike Socrata/ArcGIS, CKAN here offers no server-side SoQL/where filter on
the download: the connector fetches the whole ongoing CSV once and filters by
permit type and issue date in memory. The feed is one city per file, so the
jurisdiction is taken from config rather than a per-row city column.

Required options (all verbatim from the live CSV header, verified first):
  dataset_url     https://<domain>/dataset/<id>/resource/<id>/download/<file>.csv
  dataset_page    human-readable source link shown to customers as evidence
  city            the jurisdiction every row belongs to (the CSV is per-city)
  fields          {permit_number, permit_type, filed_date, address,
                   value?, area?, description_parts?}
  building_types  exact permit-type strings that are base commercial building permits
Optional:
  trade_types     exact permit-type string -> TradeVertical ({} when none exist)
  date_format     strptime format for filed_date (default '%Y-%m-%d')
  exclude_address_patterns  regexes; matching rows are placeholders, not real sites
  min_area_sqft_when_value_missing  keep valueless building permits at/above this size

San Antonio addresses embed the city and ZIP in one field
("8751 STATE HWY 151, City of San Antonio, TX 78245"): the street is the text
before the first comma and the ZIP is the 5-digit group after the state.

Owner/contact names are never ingested. ANTI-HALLUCINATION: only exact
permit-type strings are classified; anything else is (None, False).
"""

import csv
import io
import re
from datetime import date, datetime, timezone
from typing import Optional

import httpx

from municipal_intel.adapters.connectors.arcgis_permits import (
    _parse_number,
    compose_text,
    keep_trade_permits_at_building_sites,
    meets_size,
)
from municipal_intel.adapters.connectors.http import PoliteHttpClient
from municipal_intel.domain.errors import PortalError
from municipal_intel.domain.models import PermitFiling, PermitSourceSystem
from municipal_intel.engine.address_normalizer import normalize_address

_ZIP_AFTER_STATE = re.compile(r"\b[A-Z]{2}\s+(\d{5})(?:-\d{4})?\b")
_TYPE_SLUG = re.compile(r"[^a-z0-9]+")


def _parse_csv_date(raw: object, fmt: str) -> Optional[datetime]:
    if not isinstance(raw, str) or not raw.strip():
        return None
    try:
        return datetime.strptime(raw.strip(), fmt).replace(tzinfo=timezone.utc)
    except ValueError:
        return None


class CkanPermitConnector:
    """Implements domain.ports.PermitDataSource for one city's CKAN CSV permit extract."""

    def __init__(
        self,
        dataset_url: str,
        dataset_page: str,
        city: str,
        fields: dict,
        building_types: list[str],
        trade_types: Optional[dict[str, str]] = None,
        date_format: str = "%Y-%m-%d",
        state: str = "TX",
        exclude_address_patterns: Optional[list[str]] = None,
        min_area_sqft_when_value_missing: Optional[float] = None,
        client: Optional[httpx.Client] = None,
        # Accepted for a uniform connector signature; the CSV has no server-side paging.
        page_size: int = 5000,
    ):
        if not dataset_url.startswith("https://"):
            raise ValueError("dataset_url must be HTTPS")
        self.dataset_url = dataset_url
        self.dataset_page = dataset_page
        self.city = city
        self.fields = fields
        self.building_types = set(building_types)
        self.trade_types = dict(trade_types or {})
        self.date_format = date_format
        self.state = state
        self.exclude = [re.compile(p, re.IGNORECASE) for p in exclude_address_patterns or []]
        self.min_area_sqft_when_value_missing = min_area_sqft_when_value_missing
        # 5 MB+ downloads: a longer timeout than the default per-request HTTP client.
        self._client = client or PoliteHttpClient(min_interval_seconds=1.0, timeout_seconds=120.0)
        self._owns_client = client is None

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def _fetch_rows(self) -> list[dict]:
        try:
            response = self._client.get(self.dataset_url)
            response.raise_for_status()
        except httpx.HTTPError as exc:
            raise PortalError(f"CKAN request to {self.dataset_url} failed: {exc}") from exc
        text = response.text
        if not text:
            raise PortalError(f"CKAN resource {self.dataset_url} returned an empty body")
        reader = csv.DictReader(io.StringIO(text))
        return list(reader)

    def classify(self, permit_type_raw: str) -> tuple[Optional[str], bool]:
        return self.trade_types.get(permit_type_raw), permit_type_raw in self.building_types

    def _street_and_zip(self, raw_address: str) -> tuple[str, Optional[str]]:
        """SA packs 'STREET, City of ..., ST ZIP' into one field."""
        street = raw_address.split(",", 1)[0].strip()
        match = _ZIP_AFTER_STATE.search(raw_address)
        return street, match.group(1) if match else None

    def fetch_permits(
        self,
        since: date,
        zip_codes: Optional[list[str]] = None,
        min_valuation_usd: Optional[float] = None,
    ) -> list[PermitFiling]:
        today = date.today()
        if since > today:
            return []
        f = self.fields
        wanted = self.building_types | set(self.trade_types)
        zip_set = set(zip_codes) if zip_codes else None
        filings: dict[str, PermitFiling] = {}

        for row in self._fetch_rows():
            permit_type_raw = str(row.get(f["permit_type"]) or "").strip()
            if permit_type_raw not in wanted:
                continue
            filed = _parse_csv_date(row.get(f["filed_date"]), self.date_format)
            if filed is None or not since <= filed.date() <= today:
                continue
            raw_address = str(row.get(f["address"]) or "").strip()
            street, zip_code = self._street_and_zip(raw_address)
            if not street or any(p.search(street) for p in self.exclude):
                continue
            if zip_set is not None and zip_code not in zip_set:
                continue

            permit_number = str(row.get(f["permit_number"]) or "").strip()
            if not permit_number:
                continue

            trade, is_building = self.classify(permit_type_raw)
            value = _parse_number(row.get(f["value"])) if "value" in f else None
            area = _parse_number(row.get(f["area"])) if "area" in f else None
            if is_building and not meets_size(value, area, min_valuation_usd, self.min_area_sqft_when_value_missing):
                continue

            address_key = normalize_address(street)
            # Trade permits share the parent building permit's number (COM-BLG-PMT...),
            # so the permit type is part of the id to keep each sub-permit distinct.
            type_slug = _TYPE_SLUG.sub("-", permit_type_raw.lower()).strip("-")
            filing_id = f"{PermitSourceSystem.CITY_OPEN_DATA.value}:{self.city}:{permit_number}:{type_slug}:{address_key}"
            filings[filing_id] = PermitFiling(
                filing_id=filing_id,
                source=PermitSourceSystem.CITY_OPEN_DATA,
                external_permit_number=permit_number,
                permit_type_raw=permit_type_raw,
                trade=trade,
                is_building_permit=is_building,
                status=None,
                filed_date=filed,
                raw_street_address=street,
                normalized_address_key=address_key,
                city=self.city,
                state=self.state,
                zip_code=zip_code,
                valuation_usd=value,
                area_sqft=area,
                contractor_raw=None,
                work_description=compose_text(row, f.get("description_parts", [])),
                source_url=self.dataset_page,
            )
        return keep_trade_permits_at_building_sites(list(filings.values()))
