"""
US Census Bureau batch geocoder (free, public, no API key).

Verified live 2026-12-05:
  POST https://geocoding.geo.census.gov/geocoder/locations/addressbatch
  multipart: benchmark=Public_AR_Current, addressFile=<CSV id,street,city,state,zip>
  returns CSV: id,"input",Match|No_Match|Tie[,Exact|Non_Exact,"matched","lon,lat",tiger_id,side]

Accepts up to 10,000 rows per request; we send 1,000 so each request stays
short. Uses PoliteHttpClient (identifying User-Agent, 1 request/second,
backoff) like every other external source.
"""

import csv
import io
from dataclasses import dataclass
from typing import Optional

import httpx

from municipal_intel.adapters.connectors.http import PoliteHttpClient
from municipal_intel.domain.errors import PortalError

BATCH_URL = "https://geocoding.geo.census.gov/geocoder/locations/addressbatch"
BATCH_SIZE = 1000


@dataclass(frozen=True)
class AddressInput:
    key: str
    street: str
    city: str
    state: str
    zip_code: Optional[str]


def _csv_field(value: str) -> str:
    # The batch format is plain CSV; commas inside a field would shift columns.
    return value.replace(",", " ").replace("\n", " ").strip()


def parse_batch_response(text: str, keys_by_row_id: dict[str, str]) -> dict[str, Optional[tuple[float, float]]]:
    """Map each input key to (latitude, longitude), or None when Census found no match."""
    results: dict[str, Optional[tuple[float, float]]] = dict.fromkeys(keys_by_row_id.values())
    for row in csv.reader(io.StringIO(text)):
        if len(row) < 3 or row[0] not in keys_by_row_id:
            continue
        if row[2] == "Match" and len(row) >= 6:
            lon, lat = (float(part) for part in row[5].split(","))
            results[keys_by_row_id[row[0]]] = (lat, lon)
    return results


class CensusGeocoder:
    def __init__(self, client: Optional[PoliteHttpClient] = None):
        self._client = client or PoliteHttpClient(min_interval_seconds=1.0, timeout_seconds=300)
        self._owns_client = client is None

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def geocode(self, addresses: list[AddressInput]) -> dict[str, Optional[tuple[float, float]]]:
        results: dict[str, Optional[tuple[float, float]]] = {}
        for start in range(0, len(addresses), BATCH_SIZE):
            chunk = addresses[start : start + BATCH_SIZE]
            keys_by_row_id = {str(i): a.key for i, a in enumerate(chunk)}
            body = "\n".join(
                ",".join(
                    [str(i), _csv_field(a.street), _csv_field(a.city), _csv_field(a.state), _csv_field(a.zip_code or "")]
                )
                for i, a in enumerate(chunk)
            )
            try:
                response = self._client.post(
                    BATCH_URL,
                    data={"benchmark": "Public_AR_Current"},
                    files={"addressFile": ("addresses.csv", body.encode("utf-8"), "text/csv")},
                )
                response.raise_for_status()
            except httpx.HTTPError as exc:
                raise PortalError(f"Census geocoder request failed: {exc}") from exc
            results.update(parse_batch_response(response.text, keys_by_row_id))
        return results
