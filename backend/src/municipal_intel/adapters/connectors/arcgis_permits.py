"""
Config-driven connector for city permit layers published on ArcGIS
(FeatureServer / MapServer `.../query`), the most common open-data platform
among DFW cities. Adding a city means adding a YAML entry, not code.

Required options (all verbatim from the city's layer, verified live first):
  layer_url        e.g. https://services5.arcgis.com/.../FeatureServer/0
  dataset_page     human-readable source link shown to customers as evidence
  city, state      the jurisdiction every row belongs to (layers are per-city)
  fields           {permit_number (field or list joined with '-'), permit_type, filed_date,
                    address | address_parts, zip_code?, value?, area?, status?,
                    status_date?, description_parts?, parcel_parts?}
  building_types   exact permit-type strings that are base commercial building permits
  trade_types      exact permit-type string -> TradeVertical ({} if the city has none)
Optional:
  exclude_address_patterns  regexes; matching rows are placeholders, not real sites
  extra_where               additional filter, e.g. allowed work types

Owner names are never read: on residential trade permits they are private
individuals (data minimization; see docs/ARCHITECTURE.md, Legal & compliance).

ANTI-HALLUCINATION: only exact permit-type strings are classified; anything
else is (None, False) and can never raise or suppress a lead.
"""

import re
from datetime import date, datetime, timezone
from typing import Optional

import httpx

from municipal_intel.adapters.connectors.http import PoliteHttpClient
from municipal_intel.domain.errors import PortalError
from municipal_intel.domain.models import PermitFiling, PermitSourceSystem
from municipal_intel.engine.address_normalizer import normalize_address, street_suffix_base

_NUMBER = re.compile(r"[^0-9.]")


def _parse_number(raw: object) -> Optional[float]:
    if raw is None or raw == "":
        return None
    if isinstance(raw, (int, float)):
        return float(raw) if raw > 0 else None
    cleaned = _NUMBER.sub("", str(raw))  # "$9,121,000.00" -> 9121000.00
    try:
        value = float(cleaned)
    except ValueError:
        return None
    return value if value > 0 else None


def _parse_epoch_ms(raw: object) -> Optional[datetime]:
    if not isinstance(raw, (int, float)):
        return None
    return datetime.fromtimestamp(raw / 1000, tz=timezone.utc)


def sql_string_list(values) -> str:
    """'A', 'B' for an SQL IN (...) list; values come from our own config."""
    return ", ".join("'" + str(v).replace("'", "''") + "'" for v in sorted(values))


def compose_text(row: dict, field_names: list[str]) -> Optional[str]:
    """Joins non-empty, non-placeholder values: 'Remodel · Office · Medical Office'."""
    parts: list[str] = []
    for name in field_names:
        text = str(row.get(name) or "").strip()
        if text and text.upper() not in ("NA", "N/A", name.upper()) and text not in parts:
            parts.append(text)
    return " · ".join(parts) or None


def meets_size(
    value: Optional[float], area: Optional[float], min_value: Optional[float], min_area: Optional[float]
) -> bool:
    """$min_value+ when the value is known, else min_area+ sq ft (the Dallas rule)."""
    if min_value is None:
        return True
    if value:
        return value >= min_value
    return min_area is not None and area is not None and area >= min_area


def keep_trade_permits_at_building_sites(filings: list[PermitFiling]) -> list[PermitFiling]:
    """
    Trade permits matter only where a commercial building permit exists
    (same address, the same address spelled with/without its street suffix,
    or the same parcel). Dropping the rest keeps home addresses (residential
    trade work) out of the database entirely.
    """
    def loose(f: PermitFiling) -> set[tuple[str, str]]:
        key = f.normalized_address_key
        return {(f.city, key), (f.city, street_suffix_base(key) or key)}

    sites: set[tuple[str, str]] = set()
    parcels = {(f.city, f.parcel_key) for f in filings if f.is_building_permit and f.parcel_key}
    for f in filings:
        if f.is_building_permit:
            sites |= loose(f)
    return [
        f for f in filings
        if f.is_building_permit or loose(f) & sites or (f.parcel_key and (f.city, f.parcel_key) in parcels)
    ]


class ArcGisPermitConnector:
    """Implements domain.ports.PermitDataSource for one city's ArcGIS permit layer."""

    def __init__(
        self,
        layer_url: str,
        dataset_page: str,
        city: str,
        fields: dict,
        building_types: list[str],
        trade_types: dict[str, str],
        state: str = "TX",
        exclude_address_patterns: Optional[list[str]] = None,
        min_area_sqft_when_value_missing: Optional[float] = None,
        extra_where: Optional[str] = None,
        client: Optional[httpx.Client] = None,
        page_size: int = 1000,
    ):
        if not layer_url.startswith("https://"):
            raise ValueError("layer_url must be HTTPS")
        if page_size < 1:
            raise ValueError("page_size must be greater than zero")
        self.query_url = layer_url.rstrip("/") + "/query"
        self.dataset_page = dataset_page
        self.city = city
        self.state = state
        self.fields = fields
        self.building_types = set(building_types)
        self.trade_types = dict(trade_types)
        self.exclude = [re.compile(p, re.IGNORECASE) for p in exclude_address_patterns or []]
        self.min_area_sqft_when_value_missing = min_area_sqft_when_value_missing
        # Trusted SQL from our own config (e.g. Arlington: FOLDERTYPE='CP' work types).
        self.extra_where = extra_where
        self.page_size = page_size
        self._client = client or PoliteHttpClient(min_interval_seconds=1.0)
        self._owns_client = client is None

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def classify(self, permit_type_raw: str) -> tuple[Optional[str], bool]:
        return self.trade_types.get(permit_type_raw), permit_type_raw in self.building_types

    def _address(self, attrs: dict) -> str:
        if "address" in self.fields:
            return str(attrs.get(self.fields["address"]) or "").strip()
        parts = [attrs.get(name) for name in self.fields["address_parts"]]
        return " ".join(str(p).strip() for p in parts if p not in (None, "")).strip()

    def _description(self, attrs: dict) -> Optional[str]:
        return compose_text(attrs, self.fields.get("description_parts", []))

    def _permit_number(self, attrs: dict) -> str:
        """One field, or several joined with '-' (Arlington: FOLDERYEAR-FOLDERSEQUENCE)."""
        spec = self.fields["permit_number"]
        names = spec if isinstance(spec, list) else [spec]
        parts = [str(attrs.get(n) or "").strip() for n in names]
        return "-".join(parts) if all(parts) else ""

    def _latest_row_per_permit(self, rows: list[dict]) -> list[dict]:
        """
        Rows repeat once per status change, and one permit can also cover
        several addresses (verified: Fort Worth PB26-12973). Keep the newest
        row per (permit, address) so no site is lost.
        """
        status_date = self.fields.get("status_date")
        latest: dict[tuple[str, str], dict] = {}
        for row in rows:
            key = (self._permit_number(row), normalize_address(self._address(row)))
            current = latest.get(key)
            if current is None or (
                status_date and (row.get(status_date) or 0) >= (current.get(status_date) or 0)
            ):
                latest[key] = row
        return list(latest.values())

    def _meets_size(self, value: Optional[float], area: Optional[float], min_value: Optional[float]) -> bool:
        return meets_size(value, area, min_value, self.min_area_sqft_when_value_missing)

    def _parcel_key(self, attrs: dict) -> Optional[str]:
        """The layer's own parcel fields (Fort Worth: legal description, block, lot), only when all are present."""
        names = self.fields.get("parcel_parts") or []
        parts = [str(attrs.get(n) or "").strip().upper() for n in names]
        return "|".join(parts) if parts and all(parts) else None

    def _query(self, where: str) -> list[dict]:
        number_spec = self.fields["permit_number"]
        order_by = number_spec[0] if isinstance(number_spec, list) else number_spec
        rows: list[dict] = []
        offset = 0
        while True:
            params = {
                "where": where,
                "outFields": "*",
                "orderByFields": f"{order_by} ASC",
                "resultOffset": str(offset),
                "resultRecordCount": str(self.page_size),
                "returnGeometry": "false",
                "f": "json",
            }
            try:
                response = self._client.get(self.query_url, params=params)
                response.raise_for_status()
                body = response.json()
            except httpx.HTTPError as exc:
                raise PortalError(f"{self.city} ArcGIS request failed: {exc}") from exc
            except ValueError as exc:
                raise PortalError(f"{self.city} ArcGIS returned invalid JSON: {exc}") from exc
            # ArcGIS reports query errors with HTTP 200 and an "error" object.
            if not isinstance(body, dict) or "error" in body or not isinstance(body.get("features"), list):
                raise PortalError(f"{self.city} ArcGIS returned an error or unexpected shape: {str(body)[:200]}")
            page = [f.get("attributes") or {} for f in body["features"]]
            rows.extend(page)
            # ArcGIS sets exceededTransferLimit only when more rows remain.
            if not body.get("exceededTransferLimit") or not page:
                break
            offset += len(page)
        return rows

    def _fetch_rows(self, since: date) -> list[dict]:
        wanted = self.building_types | set(self.trade_types)
        where = (
            f"{self.fields['permit_type']} IN ({sql_string_list(wanted)}) "
            f"AND {self.fields['filed_date']} >= DATE '{since.isoformat()}'"
        )
        if self.extra_where:
            where += f" AND ({self.extra_where})"
        return self._query(where)

    def _to_filing(self, attrs: dict) -> Optional[PermitFiling]:
        """One source row as a filing, or None when it can't be placed (no date, address or number)."""
        f = self.fields
        filed = _parse_epoch_ms(attrs.get(f["filed_date"]))
        street = self._address(attrs)
        permit_number = self._permit_number(attrs)
        if filed is None or not street or not permit_number or any(p.search(street) for p in self.exclude):
            return None
        zip_raw = attrs.get(f["zip_code"]) if "zip_code" in f else None
        permit_type_raw = str(attrs.get(f["permit_type"]) or "")
        trade, is_building = self.classify(permit_type_raw)
        address_key = normalize_address(street)
        return PermitFiling(
            filing_id=f"{PermitSourceSystem.CITY_OPEN_DATA.value}:{self.city}:{permit_number}:{address_key}",
            source=PermitSourceSystem.CITY_OPEN_DATA,
            external_permit_number=permit_number,
            permit_type_raw=permit_type_raw,
            trade=trade,
            is_building_permit=is_building,
            status=attrs.get(f["status"]) if "status" in f else None,
            filed_date=filed,
            raw_street_address=street,
            normalized_address_key=address_key,
            city=self.city,
            state=self.state,
            zip_code=str(zip_raw).strip()[:5] if zip_raw not in (None, "") else None,
            valuation_usd=_parse_number(attrs.get(f["value"])) if "value" in f else None,
            area_sqft=_parse_number(attrs.get(f["area"])) if "area" in f else None,
            contractor_raw=None,
            work_description=self._description(attrs),
            parcel_key=self._parcel_key(attrs),
            source_url=self.dataset_page,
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
        zip_set = set(zip_codes) if zip_codes else None
        filings: list[PermitFiling] = []

        for attrs in self._latest_row_per_permit(self._fetch_rows(since)):
            filing = self._to_filing(attrs)
            if filing is None or not since <= filing.filed_date.date() <= today:
                continue
            if zip_set is not None and filing.zip_code not in zip_set:
                continue
            if filing.is_building_permit and not self._meets_size(filing.valuation_usd, filing.area_sqft, min_valuation_usd):
                continue
            filings.append(filing)
        return keep_trade_permits_at_building_sites(filings)

    def recheck(self, filings: list[PermitFiling]) -> list[PermitFiling]:
        """
        Current source rows for stored filings, by permit number, regardless of
        date window or size filters (saved/in-progress leads older than the
        window). Filings the source no longer returns are left out.
        """
        wanted = {f.filing_id for f in filings}
        spec = self.fields["permit_number"]
        names = spec if isinstance(spec, list) else [spec]
        numbers = sorted({f.external_permit_number for f in filings})
        rows: list[dict] = []
        for start in range(0, len(numbers), 40):
            clauses = []
            for number in numbers[start : start + 40]:
                parts = number.split("-", len(names) - 1) if len(names) > 1 else [number]
                if len(parts) != len(names):
                    continue
                clauses.append(
                    "(" + " AND ".join(f"{n} = {sql_string_list([p])}" for n, p in zip(names, parts, strict=True)) + ")"
                )
            if clauses:
                rows.extend(self._query(" OR ".join(clauses)))
        rechecked = (self._to_filing(attrs) for attrs in self._latest_row_per_permit(rows))
        return [f for f in rechecked if f is not None and f.filing_id in wanted]
