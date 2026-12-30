"""
Polite eTRAKiT hydrator for Collin County cities (starting with Frisco, TX).

Queries eTRAKiT's public Permit Search (`CONTAINS` permit number, since Frisco
prefixes building permits with `B`, e.g. Collin CAD `26-03427` -> `B26-03427`)
and extracts the Contractor Name directly from the matching building-permit row.
"""

from __future__ import annotations

import html
import re
import time
from typing import Optional

import httpx

from municipal_intel.adapters.hydrators.accela import AccelaHydrationResult, _non_placeholder_company

ETRAKIT_AGENCIES: dict[str, tuple[str, str]] = {
    "Frisco, TX": ("https://etrakit.friscotexas.gov/eTRAKiT/Search/permit.aspx", "ETRAKIT_FRISCO"),
}

_TAG_RE = re.compile(r"<[^>]+>")


def parse_etrakit_search_rows(page_html: str) -> list[tuple[str, str, str]]:
    """Return [(permit_no, site_address, contractor_name)] from eTRAKiT search results."""
    rows: list[tuple[str, str, str]] = []
    for m in re.finditer(
        r'<tr[^>]*id="ctl00_cplMain_rgSearchRslts_ctl00__\d+"[^>]*>(.*?)</tr>',
        page_html,
        re.IGNORECASE | re.DOTALL,
    ):
        tds = [
            re.sub(r"\s+", " ", html.unescape(_TAG_RE.sub("", td))).strip()
            for td in re.findall(r"<td[^>]*>(.*?)</td>", m.group(1), re.IGNORECASE | re.DOTALL)
        ]
        if len(tds) >= 4:
            rows.append((tds[0], tds[2], tds[3]))
    return rows


def pick_etrakit_building_match(
    rows: list[tuple[str, str, str]],
    permit_number: str,
) -> Optional[tuple[str, str]]:
    """
    Pick the building-permit row matching `permit_number` (preferring `B<num>` or
    exact `<num>`, skipping ROW/fence/sign prefixes). Returns (matched_permit, contractor).
    """
    target = permit_number.strip().upper()
    preferred = (f"B{target}", f"COM{target}", target)
    for pref in preferred:
        for pno, _, contractor in rows:
            if pno.strip().upper() == pref:
                return pno.strip(), contractor.strip()
    # Fallback: any B-prefixed permit ending with target
    for pno, _, contractor in rows:
        up = pno.strip().upper()
        if up.startswith("B") and up.endswith(target):
            return pno.strip(), contractor.strip()
    return None


class ETrakitHydrator:
    """Throttled session-backed eTRAKiT hydrator."""

    def __init__(
        self,
        *,
        delay_seconds: float = 1.5,
        timeout_seconds: float = 20.0,
        client: Optional[httpx.Client] = None,
    ) -> None:
        self.delay_seconds = delay_seconds
        self._owns_client = client is None
        self._client = client or httpx.Client(
            follow_redirects=True,
            timeout=timeout_seconds,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.9",
            },
        )
        self._last_request_at: float = 0.0

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def _pace(self) -> None:
        if self.delay_seconds <= 0 or self._last_request_at == 0.0:
            self._last_request_at = time.monotonic()
            return
        elapsed = time.monotonic() - self._last_request_at
        if elapsed < self.delay_seconds:
            time.sleep(self.delay_seconds - elapsed)
        self._last_request_at = time.monotonic()

    def hydrate_permit(
        self,
        filing_id: str,
        jurisdiction: str,
        permit_number: str,
    ) -> AccelaHydrationResult:
        spec = ETRAKIT_AGENCIES.get(jurisdiction)
        if spec is None:
            return AccelaHydrationResult(
                filing_id=filing_id,
                portal_family="UNSUPPORTED",
                last_error=f"No eTRAKiT agency configured for {jurisdiction}",
            )
        search_url, portal_family = spec
        try:
            self._pace()
            r1 = self._client.get(search_url)
            r1.raise_for_status()
            form: dict[str, str] = {}
            for m in re.finditer(r"<input\b([^>]+)>", r1.text, re.IGNORECASE):
                attrs = m.group(1)
                n = re.search(r'name="([^"]+)"', attrs)
                t = re.search(r'type="([^"]+)"', attrs)
                v = re.search(r'value="([^"]*)"', attrs)
                if n and t and t.group(1).lower() == "hidden":
                    form[n.group(1)] = html.unescape(v.group(1)) if v else ""
            form["ctl00$cplMain$ddSearchBy"] = "Permit_Main.PERMIT_NO"
            form["ctl00$cplMain$ddSearchOper"] = "CONTAINS"
            form["ctl00$cplMain$txtSearchString"] = permit_number.strip()
            form["ctl00$cplMain$btnSearch"] = "Search"

            r2 = self._client.post(str(r1.url), data=form, headers={"Referer": str(r1.url)})
            r2.raise_for_status()

            rows = parse_etrakit_search_rows(r2.text)
            hit = pick_etrakit_building_match(rows, permit_number)
            if hit is None:
                return AccelaHydrationResult(
                    filing_id=filing_id,
                    portal_family=portal_family,
                    last_error="Building permit not found in eTRAKiT search",
                )
            _, contractor_raw = hit
            gc_name = _non_placeholder_company(contractor_raw)
            return AccelaHydrationResult(
                filing_id=filing_id,
                portal_family=portal_family,
                portal_record_url=search_url,
                portal_status=None,
                licensed_contractor_name=gc_name,
                licensed_contractor_role="Building Contractor" if gc_name else None,
                licensed_contractor_license=None,
                applicant_company=None,
            )
        except httpx.HTTPError as exc:
            return AccelaHydrationResult(
                filing_id=filing_id,
                portal_family=portal_family,
                last_error=str(exc),
            )
