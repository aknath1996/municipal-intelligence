"""
Google Places API (New) business phone & website enrichment for cached DFW
contractors/companies.

Only queries public business listings via `places:searchText` with a minimal
FieldMask (id, displayName, nationalPhoneNumber, websiteUri, formattedAddress).
Accepts a result ONLY when:
  1. The formatted address is in Texas, AND
  2. The returned business display name confidently matches our normalized
     company core (never attaches an unrelated company's phone number).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional

import httpx

from municipal_intel.adapters.hydrators.tdlr_licenses import (
    canonical_company_core,
    format_us_phone,
)

PLACES_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText"
_FIELD_MASK = "places.id,places.displayName,places.nationalPhoneNumber,places.websiteUri,places.formattedAddress"
_TX_ADDR_RE = re.compile(r"(?:,\s*|\s)TX(?:\s+\d{5}|\b)")


@dataclass(frozen=True)
class GooglePlaceMatch:
    place_id: str
    display_name: str
    business_phone: Optional[str]
    business_website: Optional[str]


def is_confident_business_match(
    query_name: str,
    display_name: str,
    formatted_address: str,
) -> bool:
    """Require Texas address + strict normalized company-name match."""
    if not _TX_ADDR_RE.search(formatted_address or ""):
        return False
    q_core = canonical_company_core(query_name)
    d_core = canonical_company_core(display_name)
    if len(q_core) < 4 or len(d_core) < 4:
        return False
    if q_core == d_core:
        return True
    # Allow prefix/substring only when the shorter core is substantial (e.g. "beck group" vs "the beck group").
    q_tokens = [t for t in q_core.split() if t != "the"]
    d_tokens = [t for t in d_core.split() if t != "the"]
    if not q_tokens or not d_tokens:
        return False
    if q_tokens == d_tokens:
        return True
    if len(q_tokens) >= 2 and q_tokens == d_tokens[: len(q_tokens)]:
        return True
    if len(d_tokens) >= 2 and d_tokens == q_tokens[: len(d_tokens)]:
        return True
    return False


def _safe_http_url(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    u = raw.strip()
    if u.startswith("https://") or u.startswith("http://"):
        return u
    return None


def lookup_google_place_business(
    company_name: str,
    api_key: str,
    *,
    client: Optional[httpx.Client] = None,
) -> Optional[GooglePlaceMatch]:
    """Look up a DFW company on Google Places API (New); returns None unless confidently matched."""
    if not api_key or len(canonical_company_core(company_name)) < 4:
        return None

    headers = {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": api_key,
        "X-Goog-FieldMask": _FIELD_MASK,
    }
    payload = {
        "textQuery": f"{company_name.strip()} Dallas Fort Worth TX",
        "maxResultCount": 3,
        "locationBias": {
            "circle": {
                "center": {"latitude": 32.85, "longitude": -96.95},
                "radius": 50000.0,
            }
        },
    }
    owns = client is None
    sess = client or httpx.Client(timeout=15.0)
    try:
        r = sess.post(PLACES_SEARCH_URL, json=payload, headers=headers)
        if r.status_code != 200:
            return None
        places = r.json().get("places") or []
        for place in places:
            dname = ((place.get("displayName") or {}).get("text") or "").strip()
            addr = (place.get("formattedAddress") or "").strip()
            if not is_confident_business_match(company_name, dname, addr):
                continue
            phone = format_us_phone(place.get("nationalPhoneNumber"))
            website = _safe_http_url(place.get("websiteUri"))
            if not phone and not website:
                continue
            return GooglePlaceMatch(
                place_id=(place.get("id") or "").strip(),
                display_name=dname,
                business_phone=phone,
                business_website=website,
            )
        return None
    except (httpx.HTTPError, ValueError):
        return None
    finally:
        if owns:
            sess.close()
