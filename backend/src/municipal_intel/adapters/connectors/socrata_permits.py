"""
Config-driven connector for permit datasets on Socrata (SODA 2 JSON API),
including multi-city datasets such as Collin CAD's building permits on
data.texas.gov (`82ee-gbj5`), which covers Plano, Frisco, McKinney, Allen,
Richardson and more in one feed.

Required options (all verbatim from the dataset, verified live first):
  dataset_url     https://<domain>/resource/<id>.json
  dataset_page    human-readable source link shown to customers as evidence
  city_field      column naming the issuing city
  city_map        raw city value -> display city; only these cities are kept
  fields          {permit_number, permit_type, filed_date (ISO floating timestamp),
                   address, zip_code?, value?, area?, project_name?, description_parts?}
  building_types  exact permit-type strings that are base commercial building permits
Optional:
  trade_types     exact permit-type string -> TradeVertical ({} when none exist)
  extra_where     additional SoQL filter (e.g. "proprescom='Commercial'")
  source_system   PermitSourceSystem value (default CITY_OPEN_DATA)

Owner names are never requested. ANTI-HALLUCINATION: only exact permit-type
strings are classified.
"""

import os
import re
from datetime import date, datetime, timezone
from typing import Optional

import httpx

from municipal_intel.adapters.connectors.arcgis_permits import (
    _parse_number,
    compose_text,
    keep_trade_permits_at_building_sites,
    meets_size,
    sql_string_list,
)
from municipal_intel.adapters.connectors.http import PoliteHttpClient
from municipal_intel.domain.errors import PortalError
from municipal_intel.domain.models import PermitFiling, PermitSourceSystem
from municipal_intel.engine.address_normalizer import normalize_address


def _parse_floating_timestamp(raw: object) -> Optional[datetime]:
    """Socrata floating timestamp '2026-11-03T00:00:00.000' (no zone) -> UTC date."""
    if not isinstance(raw, str) or len(raw) < 10:
        return None
    try:
        return datetime.strptime(raw[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


class SocrataPermitConnector:
    """Implements domain.ports.PermitDataSource for a (possibly multi-city) Socrata dataset."""

    def __init__(
        self,
        dataset_url: str,
        dataset_page: str,
        city_field: str,
        city_map: dict[str, str],
        fields: dict,
        building_types: list[str],
        trade_types: Optional[dict[str, str]] = None,
        extra_where: Optional[str] = None,
        source_system: str = PermitSourceSystem.CITY_OPEN_DATA.value,
        state: str = "TX",
        exclude_address_patterns: Optional[list[str]] = None,
        min_area_sqft_when_value_missing: Optional[float] = None,
        app_token: Optional[str] = None,
        client: Optional[httpx.Client] = None,
        page_size: int = 5000,
    ):
        if not dataset_url.startswith("https://"):
            raise ValueError("dataset_url must be HTTPS")
        if page_size < 1:
            raise ValueError("page_size must be greater than zero")
        if not city_map:
            raise ValueError("city_map must list at least one city")
        self.dataset_url = dataset_url
        self.dataset_page = dataset_page
        self.city_field = city_field
        self.city_map = dict(city_map)
        self.fields = fields
        self.building_types = set(building_types)
        self.trade_types = dict(trade_types or {})
        self.extra_where = extra_where
        self.source = PermitSourceSystem(source_system)
        self.state = state
        self.exclude = [re.compile(p, re.IGNORECASE) for p in exclude_address_patterns or []]
        self.min_area_sqft_when_value_missing = min_area_sqft_when_value_missing
        # A Socrata app token works on every Socrata domain; sent only as a header.
        self.app_token = app_token if app_token is not None else os.environ.get("SOCRATA_APP_TOKEN")
        self.page_size = page_size
        self._client = client or PoliteHttpClient(min_interval_seconds=1.0)
        self._owns_client = client is None

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def _fetch_rows(self, since: date, through: date) -> list[dict]:
        f = self.fields
        wanted = self.building_types | set(self.trade_types)
        where = (
            f"{f['permit_type']} IN ({sql_string_list(wanted)}) "
            f"AND {self.city_field} IN ({sql_string_list(self.city_map)}) "
            f"AND {f['filed_date']} >= '{since.isoformat()}T00:00:00' "
            f"AND {f['filed_date']} <= '{through.isoformat()}T23:59:59'"
        )
        if self.extra_where:
            where += f" AND ({self.extra_where})"
        headers = {"X-App-Token": self.app_token} if self.app_token else {}

        rows: list[dict] = []
        offset = 0
        while True:
            params = {
                "$where": where,
                "$order": f"{f['permit_number']} ASC",
                "$limit": str(self.page_size),
                "$offset": str(offset),
            }
            try:
                response = self._client.get(self.dataset_url, params=params, headers=headers)
                response.raise_for_status()
                page = response.json()
            except httpx.HTTPError as exc:
                raise PortalError(f"Socrata request to {self.dataset_url} failed: {exc}") from exc
            except ValueError as exc:
                raise PortalError(f"Socrata returned invalid JSON: {exc}") from exc
            if not isinstance(page, list) or not all(isinstance(r, dict) for r in page):
                raise PortalError("Socrata returned an unexpected JSON response shape")
            rows.extend(page)
            if len(page) < self.page_size:
                break
            offset += self.page_size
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
        filings: dict[str, PermitFiling] = {}

        for row in self._fetch_rows(since, today):
            city = self.city_map.get(str(row.get(self.city_field) or ""))
            filed = _parse_floating_timestamp(row.get(f["filed_date"]))
            # Some appraisal-district rows carry future dates; never trust them.
            if city is None or filed is None or not since <= filed.date() <= today:
                continue
            street = str(row.get(f["address"]) or "").strip()
            if not street or any(p.search(street) for p in self.exclude):
                continue
            zip_code = str(row.get(f["zip_code"]) or "").strip()[:5] or None if "zip_code" in f else None
            if zip_set is not None and zip_code not in zip_set:
                continue

            permit_type_raw = str(row.get(f["permit_type"]) or "")
            trade = self.trade_types.get(permit_type_raw)
            is_building = permit_type_raw in self.building_types
            value = _parse_number(row.get(f["value"])) if "value" in f else None
            area = _parse_number(row.get(f["area"])) if "area" in f else None
            if is_building and not meets_size(value, area, min_valuation_usd, self.min_area_sqft_when_value_missing):
                continue

            permit_number = str(row.get(f["permit_number"]) or "").strip()
            if not permit_number:
                continue
            address_key = normalize_address(street)
            filing_id = f"{self.source.value}:{city}:{permit_number}:{address_key}"
            project_name = str(row.get(f["project_name"]) or "").strip() or None if "project_name" in f else None
            # Duplicate rows for the same permit and site: the last one wins.
            filings[filing_id] = PermitFiling(
                filing_id=filing_id,
                source=self.source,
                external_permit_number=permit_number,
                permit_type_raw=permit_type_raw,
                trade=trade,
                is_building_permit=is_building,
                status=None,
                filed_date=filed,
                raw_street_address=street,
                normalized_address_key=address_key,
                city=city,
                state=self.state,
                zip_code=zip_code,
                valuation_usd=value,
                area_sqft=area,
                contractor_raw=None,
                work_description=compose_text(row, f.get("description_parts", [])),
                project_name=project_name,
                source_url=self.dataset_page,
            )
        return keep_trade_permits_at_building_sites(list(filings.values()))
