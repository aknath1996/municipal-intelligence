"""
Polite, session-backed Accela Citizen Access hydrator for qualified commercial
building permits (Step B of MinLane's Index -> Hydrate pipeline).

Only reads public record detail fields:
  - exact CapDetail.aspx URL
  - official Record Status (fixes Dallas open-data status blind spot)
  - Licensed Professional business name, role, and license number
  - Applicant business name (stored separately as applicant, never assumed GC)

Personal names, emails, and phone numbers are intentionally NOT extracted or
stored.
"""

from __future__ import annotations

import html
import re
import time
from dataclasses import dataclass
from typing import Optional
from urllib.parse import unquote, urljoin

import httpx

# City jurisdiction -> (Accela agency code, Accela module/tab name)
ACCELA_AGENCIES: dict[str, tuple[str, str]] = {
    "Fort Worth, TX": ("CFW", "Development"),
    "Dallas, TX": ("DALLASTX", "Building"),
}

_STATUS_RE = re.compile(
    r'id=["\']ctl00_PlaceHolderMain_lblRecordStatus["\'][^>]*>([^<]+)</span>',
    re.IGNORECASE | re.DOTALL,
)
_LP_TABLE_RE = re.compile(
    r"id=['\"]tbl_licensedps['\"][^>]*>(.*?)</table>\s*</span>",
    re.IGNORECASE | re.DOTALL,
)
_APPLICANT_BIZ_RE = re.compile(
    r"Applicant:.*?<span[^>]+class=['\"]contactinfo_businessname['\"][^>]*>([^<]+)</span>",
    re.IGNORECASE | re.DOTALL,
)
_TAG_RE = re.compile(r"<[^>]+>")
_STREET_OR_ZIP_RE = re.compile(r"^(?:\d+\s+\S|.*,\s*[A-Z]{2},?\s*\d{5}|\d{6,}\b)")
_LICENSE_LINE_RE = re.compile(r"^(.+?)\s{2,}([A-Z0-9][A-Z0-9\-]{2,})$")
_COMPANY_HINT_RE = re.compile(
    r"\b(?:LLC|L\.L\.C|LP|L\.P|INC|CORP|CO\.|COMPANY|CONSTRUCTION|BUILDERS|CONTRACTORS|"
    r"CONTRACTING|GROUP|SERVICES|PARTNERS|ENTERPRISES|DEVELOPMENT|COMMERCIAL|DESIGN|"
    r"ARCHITECTS|ENGINEERING|PROPERTIES|HOMES|MECHANICAL|ELECTRIC|ELECTRICAL|PLUMBING|"
    r"HVAC|SOLUTIONS|SYSTEMS|HOLDINGS|MANAGEMENT|ASSOCIATES|STUDIO|LTD)\b",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class AccelaHydrationResult:
    filing_id: str
    portal_family: str
    portal_record_url: Optional[str] = None
    portal_status: Optional[str] = None
    licensed_contractor_name: Optional[str] = None
    licensed_contractor_role: Optional[str] = None
    licensed_contractor_license: Optional[str] = None
    applicant_company: Optional[str] = None
    last_error: Optional[str] = None


_PLACEHOLDER_COMPANIES = frozenset({
    "out to bid", "tbd", "to be determined", "none", "n/a", "na", "unknown", "owner", "self",
})


def normalize_company_name(name: str) -> str:
    """Canonical lowercase key for contractor profile deduplication."""
    cleaned = re.sub(r"[^a-z0-9\s]", " ", name.lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def _non_placeholder_company(name: Optional[str]) -> Optional[str]:
    if not name:
        return None
    norm = normalize_company_name(name)
    if not norm or norm in _PLACEHOLDER_COMPANIES:
        return None
    return name


def _clean_text(raw: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(_TAG_RE.sub(" ", raw))).strip()


def _extract_licensed_professional(page_html: str) -> tuple[Optional[str], Optional[str], Optional[str]]:
    """
    Parse Accela's tbl_licensedps cell into (company_name, role, license_number).
    Never returns a person's personal name when a company line is present.
    """
    m = _LP_TABLE_RE.search(page_html)
    if not m:
        return None, None, None

    block = m.group(1)
    # Strip leading empty spacer td and trailing row close without cutting off nested phone tables.
    cell = re.sub(
        r"^\s*<tr[^>]*>\s*<td[^>]*class=['\"]td_child_left['\"][^>]*>.*?</td>\s*<td[^>]*>",
        "",
        block,
        count=1,
        flags=re.IGNORECASE | re.DOTALL,
    )
    cell = re.sub(r"</td>\s*</tr>\s*$", "", cell, count=1, flags=re.IGNORECASE | re.DOTALL)

    first_subtable = re.search(r"<table\b", cell, re.IGNORECASE)
    header_html = cell[: first_subtable.start()] if first_subtable else cell
    after_subtables = cell[cell.rfind("</table>") + 8 :] if "</table>" in cell.lower() else ""

    raw_lines = [
        _clean_text(part)
        for part in re.split(r"<br\s*/?>", header_html, flags=re.IGNORECASE)
    ]
    lines = [line for line in raw_lines if line]

    candidate_lines: list[str] = []
    for line in lines:
        if _STREET_OR_ZIP_RE.match(line):
            break
        candidate_lines.append(line)

    company_name: Optional[str] = None
    if len(candidate_lines) >= 2:
        biz = next((ln for ln in candidate_lines[1:] if _COMPANY_HINT_RE.search(ln)), None)
        company_name = biz or candidate_lines[1]
    elif len(candidate_lines) == 1:
        if _COMPANY_HINT_RE.search(candidate_lines[0]):
            company_name = candidate_lines[0]

    role: Optional[str] = None
    license_number: Optional[str] = None
    tail_source = after_subtables if after_subtables.strip() else cell
    tail_lines = [
        re.sub(r"[ \t]+", " ", html.unescape(_TAG_RE.sub("", part))).strip()
        for part in re.split(r"<br\s*/?>", tail_source, flags=re.IGNORECASE)
    ]
    for raw_part in re.split(r"<br\s*/?>", tail_source, flags=re.IGNORECASE):
        text_keep_spaces = html.unescape(_TAG_RE.sub("", raw_part)).strip()
        if not text_keep_spaces:
            continue
        lm = _LICENSE_LINE_RE.match(text_keep_spaces)
        if lm:
            role = re.sub(r"\s+", " ", lm.group(1)).strip()
            license_number = lm.group(2).strip()
            break
    if not role:
        for line in reversed(tail_lines):
            if "contractor" in line.lower() and not _STREET_OR_ZIP_RE.match(line):
                parts = line.rsplit(" ", 1)
                if len(parts) == 2 and any(ch.isdigit() for ch in parts[1]):
                    role, license_number = parts[0].strip(), parts[1].strip()
                else:
                    role = line
                break

    return company_name, role, license_number


def parse_accela_detail_html(
    filing_id: str,
    portal_family: str,
    page_html: str,
    record_url: str,
) -> AccelaHydrationResult:
    """Extract status, licensed contractor business, and applicant business from CapDetail HTML."""
    status_match = _STATUS_RE.search(page_html)
    portal_status = _clean_text(status_match.group(1)) if status_match else None

    lp_name, lp_role, lp_license = _extract_licensed_professional(page_html)

    app_match = _APPLICANT_BIZ_RE.search(page_html)
    applicant_company = _clean_text(app_match.group(1)) if app_match else None
    if applicant_company == "":
        applicant_company = None

    return AccelaHydrationResult(
        filing_id=filing_id,
        portal_family=portal_family,
        portal_record_url=record_url,
        portal_status=portal_status,
        licensed_contractor_name=_non_placeholder_company(lp_name),
        licensed_contractor_role=lp_role if _non_placeholder_company(lp_name) else None,
        licensed_contractor_license=lp_license if _non_placeholder_company(lp_name) else None,
        applicant_company=_non_placeholder_company(applicant_company),
    )


def _extract_hidden_form_fields(page_html: str) -> dict[str, str]:
    form: dict[str, str] = {}
    for m in re.finditer(r"<input\b([^>]+)>", page_html, re.IGNORECASE):
        attrs = m.group(1)
        t = re.search(r'type=["\']([^"\']+)["\']', attrs, re.IGNORECASE)
        n = re.search(r'name=["\']([^"\']+)["\']', attrs, re.IGNORECASE)
        v = re.search(r'value=["\']([^"\']*)["\']', attrs, re.IGNORECASE)
        if n and t and t.group(1).lower() == "hidden":
            form[n.group(1)] = html.unescape(v.group(1)) if v else ""
    sel = re.search(
        r'<select[^>]+name="([^"]*ddlSearchType[^"]*)"[^>]*>.*?<option[^>]+selected[^>]+value="([^"]*)"',
        page_html,
        re.IGNORECASE | re.DOTALL,
    )
    if sel:
        form[sel.group(1)] = html.unescape(sel.group(2))
    return form


class AccelaHydrator:
    """
    Throttled, session-backed hydrator for Accela Citizen Access portals.
    Reuses one HTTP session and sleeps `delay_seconds` between permit lookups,
    with exponential backoff on 429/5xx.
    """

    def __init__(
        self,
        *,
        delay_seconds: float = 3.0,
        timeout_seconds: float = 20.0,
        max_retries: int = 2,
        client: Optional[httpx.Client] = None,
    ) -> None:
        self.delay_seconds = delay_seconds
        self.max_retries = max_retries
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
        spec = ACCELA_AGENCIES.get(jurisdiction)
        if spec is None:
            return AccelaHydrationResult(
                filing_id=filing_id,
                portal_family="UNSUPPORTED",
                last_error=f"No Accela agency configured for {jurisdiction}",
            )
        agency, module = spec
        portal_family = f"ACCELA_{agency}"
        search_url = f"https://aca-prod.accela.com/{agency}/Cap/CapHome.aspx?module={module}&TabName={module}"

        for attempt in range(self.max_retries + 1):
            try:
                self._pace()
                r1 = self._client.get(search_url)
                if r1.status_code in (429, 500, 502, 503, 504):
                    raise httpx.HTTPStatusError(
                        f"HTTP {r1.status_code}", request=r1.request, response=r1
                    )
                r1.raise_for_status()

                form = _extract_hidden_form_fields(r1.text)
                form["ctl00$ScriptManager1"] = "ctl00$PlaceHolderMain$updatePanel|ctl00$PlaceHolderMain$btnNewSearch"
                form["__EVENTTARGET"] = "ctl00$PlaceHolderMain$btnNewSearch"
                form["__EVENTARGUMENT"] = ""
                form["__ASYNCPOST"] = "true"
                form["ctl00$PlaceHolderMain$generalSearchForm$txtGSPermitNumber"] = permit_number.strip()

                r2 = self._client.post(
                    str(r1.url),
                    data=form,
                    headers={
                        "X-Requested-With": "XMLHttpRequest",
                        "X-MicrosoftAjax": "Delta=true",
                        "Referer": str(r1.url),
                    },
                )
                if r2.status_code in (429, 500, 502, 503, 504):
                    raise httpx.HTTPStatusError(
                        f"HTTP {r2.status_code}", request=r2.request, response=r2
                    )
                r2.raise_for_status()

                detail_url = self._extract_detail_url(str(r1.url), r2.text, permit_number.strip())
                if not detail_url:
                    return AccelaHydrationResult(
                        filing_id=filing_id,
                        portal_family=portal_family,
                        last_error="Record not found on Accela public search",
                    )

                r3 = self._client.get(detail_url, headers={"Referer": str(r1.url)})
                if r3.status_code in (429, 500, 502, 503, 504):
                    raise httpx.HTTPStatusError(
                        f"HTTP {r3.status_code}", request=r3.request, response=r3
                    )
                r3.raise_for_status()

                return parse_accela_detail_html(
                    filing_id=filing_id,
                    portal_family=portal_family,
                    page_html=r3.text,
                    record_url=str(r3.url),
                )
            except (httpx.HTTPError, httpx.TimeoutException) as exc:
                if attempt < self.max_retries:
                    time.sleep(min(2.0 ** (attempt + 1), 15.0))
                    continue
                return AccelaHydrationResult(
                    filing_id=filing_id,
                    portal_family=portal_family,
                    last_error=str(exc),
                )

        return AccelaHydrationResult(
            filing_id=filing_id,
            portal_family=portal_family,
            last_error="Exhausted retries",
        )

    @staticmethod
    def _extract_detail_url(base_url: str, response_text: str, permit_number: str) -> Optional[str]:
        redir = re.search(r"pageRedirect\|\|([^|]+)\|", response_text)
        if redir:
            target = unquote(redir.group(1))
            if "CapDetail.aspx" in target:
                return urljoin(base_url, target)
            return None

        for m in re.finditer(
            r'href=["\']([^"\']*CapDetail\.aspx[^"\']*)["\'][^>]*>(.*?)</a>',
            response_text,
            re.IGNORECASE | re.DOTALL,
        ):
            if _clean_text(m.group(2)).lower() == permit_number.lower():
                return urljoin(base_url, html.unescape(m.group(1)))
        return None
