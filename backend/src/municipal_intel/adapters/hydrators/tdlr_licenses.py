"""
Official Texas TDLR All Licenses enrichment (data.texas.gov dataset 7358-krk7).

Looks up cached contractor/company names against TDLR's public license registry
to attach verified business phone numbers and active state license metadata.
Matches ONLY on exact normalized company name (ignoring punctuation/LLC/Inc
suffix variations) so we never attach the wrong company's phone number.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional

import httpx

TDLR_LICENSES_URL = "https://data.texas.gov/resource/7358-krk7.json"

_SUFFIX_RE = re.compile(
    r"\b(?:llc|l\.l\.c|lp|l\.p|llp|inc|incorporated|corp|corporation|co|company|ltd|limited|pllc|pc)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class TdlrLicenseMatch:
    business_name: str
    business_phone: str
    license_number: Optional[str]
    license_type: Optional[str]


def canonical_company_core(name: str) -> str:
    """Normalized company name stripped of legal entity suffixes for exact matching."""
    no_suffix = _SUFFIX_RE.sub(" ", name.lower())
    cleaned = re.sub(r"[^a-z0-9\s]", " ", no_suffix)
    return re.sub(r"\s+", " ", cleaned).strip()


def format_us_phone(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 11 and digits.startswith("1"):
        digits = digits[1:]
    if len(digits) != 10:
        return None
    return f"({digits[:3]}) {digits[3:6]}-{digits[6:]}"


def lookup_tdlr_business(
    company_name: str,
    *,
    client: Optional[httpx.Client] = None,
) -> Optional[TdlrLicenseMatch]:
    """
    Query TDLR 7358-krk7 for an exact normalized business-name match with a
    valid 10-digit business telephone. Returns None if no exact match exists.
    """
    core = canonical_company_core(company_name)
    if len(core) < 4:
        return None

    # Use first 2 significant words as a narrow Socrata prefix filter, then verify exact core match.
    tokens = core.split()
    prefix = " ".join(tokens[:2]).upper().replace("'", "''")
    owns = client is None
    sess = client or httpx.Client(timeout=15.0, headers={"User-Agent": "MinLane/1.0 (+https://minlane.com)"})
    try:
        r = sess.get(
            TDLR_LICENSES_URL,
            params={
                "$select": "business_name,business_telephone,license_number,license_type",
                "$where": f"upper(business_name) like '{prefix}%' AND business_telephone IS NOT NULL",
                "$limit": 25,
            },
        )
        if r.status_code != 200:
            return None
        rows = r.json()
        if not isinstance(rows, list):
            return None
        for row in rows:
            bname = (row.get("business_name") or "").strip()
            if not bname:
                continue
            if canonical_company_core(bname) != core:
                continue
            phone = format_us_phone(row.get("business_telephone"))
            if not phone:
                continue
            return TdlrLicenseMatch(
                business_name=bname,
                business_phone=phone,
                license_number=(row.get("license_number") or "").strip() or None,
                license_type=(row.get("license_type") or "").strip() or None,
            )
        return None
    except (httpx.HTTPError, ValueError):
        return None
    finally:
        if owns:
            sess.close()
