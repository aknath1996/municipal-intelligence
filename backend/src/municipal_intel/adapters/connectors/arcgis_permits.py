"""
Config-driven connector for city permit layers published on ArcGIS
(FeatureServer / MapServer `.../query`), the most common open-data platform
among DFW cities. Adding a city means adding a YAML entry, not code.

Required options (all verbatim from the city's layer, verified live first):
  layer_url        e.g. https://services5.arcgis.com/.../FeatureServer/0
  dataset_page     human-readable source link shown to customers as evidence
  city, state      the jurisdiction every row belongs to (layers are per-city)
  fields           {permit_number, permit_type, filed_date, address | address_parts,
                    zip_code?, value?, area?, status?, status_date?, description_parts?}
  building_types   exact permit-type strings that are base commercial building permits
  trade_types      exact permit-type string -> TradeVertical
Optional:
  exclude_address_patterns  regexes; matching rows are placeholders, not real sites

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
from municipal_intel.engine.address_normalizer import normalize_address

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
        names = self.fields.get("description_parts", [])
        parts: list[str] = []
        for name in names:
            text = str(attrs.get(name) or "").strip()
            if text and text.upper() not in ("NA", "N/A", name.upper()) and text not in parts:
                parts.append(text)
        return " · ".join(parts) or None

    def _latest_row_per_permit(self, rows: list[dict]) -> list[dict]:
        """
        Rows repeat once per status change, and one permit can also cover
        several addresses (verified: Fort Worth PB26-12973). Keep the newest
        row per (permit, address) so no site is lost.
        """
        number_field = self.fields["permit_number"]
        status_date = self.fields.get("status_date")
        latest: dict[tuple[str, str], dict] = {}
        for row in rows:
            key = (str(row.get(number_field) or "").strip(), normalize_address(self._address(row)))
            current = latest.get(key)
            if current is None or (
                status_date and (row.get(status_date) or 0) >= (current.get(status_date) or 0)
            ):
                latest[key] = row
        return list(latest.values())

    @staticmethod
    def _only_at_building_sites(filings: list[PermitFiling]) -> list[PermitFiling]:
        """
        Trade permits matter only where a commercial building permit exists.
        Dropping the rest keeps home addresses (residential trade work) out of
        the database entirely.
        """
        sites = {f.normalized_address_key for f in filings if f.is_building_permit}
        return [f for f in filings if f.is_building_permit or f.normalized_address_key in sites]

    def _meets_size(self, value: Optional[float], area: Optional[float], min_value: Optional[float]) -> bool:
        if min_value is None:
            return True
        if value:
            return value >= min_value
        min_area = self.min_area_sqft_when_value_missing
        return min_area is not None and area is not None and area >= min_area

    def _fetch_rows(self, since: date) -> list[dict]:
        wanted = sorted(self.building_types | set(self.trade_types))
        type_list = ", ".join("'" + t.replace("'", "''") + "'" for t in wanted)
        where = (
            f"{self.fields['permit_type']} IN ({type_list}) "
            f"AND {self.fields['filed_date']} >= DATE '{since.isoformat()}'"
        )
        rows: list[dict] = []
        offset = 0
        while True:
            params = {
                "where": where,
                "outFields": "*",
                "orderByFields": f"{self.fields['permit_number']} ASC",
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
        zip_set = set(zip_codes) if zip_codes else None
        filings: list[PermitFiling] = []

        for attrs in self._latest_row_per_permit(self._fetch_rows(since)):
            filed = _parse_epoch_ms(attrs.get(f["filed_date"]))
            if filed is None or not since <= filed.date() <= today:
                continue
            street = self._address(attrs)
            if not street or any(p.search(street) for p in self.exclude):
                continue
            zip_raw = attrs.get(f["zip_code"]) if "zip_code" in f else None
            zip_code = str(zip_raw).strip()[:5] if zip_raw not in (None, "") else None
            if zip_set is not None and zip_code not in zip_set:
                continue

            permit_type_raw = str(attrs.get(f["permit_type"]) or "")
            trade, is_building = self.classify(permit_type_raw)
            value = _parse_number(attrs.get(f["value"])) if "value" in f else None
            area = _parse_number(attrs.get(f["area"])) if "area" in f else None
            if is_building and not self._meets_size(value, area, min_valuation_usd):
                continue

            permit_number = str(attrs.get(f["permit_number"]) or "").strip()
            if not permit_number:
                continue
            address_key = normalize_address(street)
            filings.append(
                PermitFiling(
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
                    zip_code=zip_code,
                    valuation_usd=value,
                    area_sqft=area,
                    contractor_raw=None,
                    work_description=self._description(attrs),
                    source_url=self.dataset_page,
                )
            )
        return self._only_at_building_sites(filings)
