"""
Automated Fort Worth Accela public report fetchers & parsers (Step B hydration
for City of Fort Worth commercial building permits).

Cloudflare's WAF challenges direct `CapDetail.aspx` page scrapes on
`aca-prod.accela.com/CFW`, but Fort Worth's official Accela public reports are
unblocked and return structured PDFs:
  1. `reportID=761` ("Building Permits", `DEV_Web_Pbuild.pdf`) — bulk issued
     permits for a date range, including Commercial/Residential flag, Status,
     Valuation, Sq Ft, and licensed Contractor business name.
  2. `reportID=821` ("Record Summary", `CaseInformationSheet.pdf`) — single
     permit summary for any Record ID (including Pending / In-Review permits),
     including Status, LICENSED PROFESSIONALS, and Applicant business name.

Personal names, emails, and personal phone numbers are intentionally NOT stored.
"""

from __future__ import annotations

import html
import re
import time
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Optional
from urllib.parse import urljoin

import httpx
import pymupdf

from municipal_intel.adapters.hydrators.accela import (
    AccelaHydrationResult,
    _non_placeholder_company,
)

FORT_WORTH_AGENCIES: frozenset[str] = frozenset({"Fort Worth, TX"})

_CAP_HOME_URL = (
    "https://aca-prod.accela.com/CFW/Cap/CapHome.aspx?module=Development&TabName=Development"
)
_REPORT_PARAM_URL = (
    "https://aca-prod.accela.com/CFW/Report/ReportParameter.aspx"
    "?module=Development&reportID={report_id}&reportType=LINK_REPORT_LIST"
)

_PERMIT_LINE_RE = re.compile(r"^([A-Z]{1,4}\d{2}-\d{4,6})$")
_STREET_OR_PO_RE = re.compile(
    r"^(?:\d+\s+\S|P\.?\s*O\.?\s*BOX\b|PO\s+BOX\b|\(?\d{3}\)?[\s\-]?\d{3}[\s\-]?\d{4}\b)",
    re.IGNORECASE,
)
_PHONE_ONLY_RE = re.compile(r"^[\d\-\(\)\s\.]{7,}$")
_STATUS_LINE_RE = re.compile(r"^Status:\s*(.+)$", re.IGNORECASE)
_CASE_STATUS_RE = re.compile(r"\bStatus:\s*([A-Za-z][A-Za-z0-9 /\-]{1,40}?)(?:\s+Age:|\n|$)")
_CONTACT_LINE_RE = re.compile(
    r"^(Applicant|Site Contact|Plans Exam Contact|Contractor|Primary Contact)\s+"
    r"([^,\n]+?),\s*(.+)$",
    re.IGNORECASE,
)
_EMAIL_OR_PHONE_TAIL_RE = re.compile(
    r"\s+(?:[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}|\(?\d{2,3}\)?[\-\s]+\d[\d\-\)\s]{4,}).*$"
)
_ENTITY_SUFFIX_TRAIL_RE = re.compile(
    r"^(.+?\b(?:L\.?L\.?C\.?|INC\.?|L\.?P\.?|CORP\.?|CORPORATION|COMPANY|LTD\.?))\s+[A-Za-z][A-Za-z.\-']+(?:\s+[A-Za-z][A-Za-z.\-']+){1,2}$",
    re.IGNORECASE,
)


def _clean_business_name(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    cleaned = _EMAIL_OR_PHONE_TAIL_RE.sub("", raw).strip(" ,")
    if not cleaned or _PHONE_ONLY_RE.match(cleaned) or sum(ch.isalpha() for ch in cleaned) < 2:
        return None
    return _non_placeholder_company(cleaned)
_LP_ROLE_RE = re.compile(
    r"^([A-Z0-9][A-Z0-9\-]{1,18})\s+"
    r"(Bldg\s*-\s*Contractor|Commercial\s+Contractor|General\s+Contractor|"
    r"Electrical\s+Contractor|Mechanical\s+Contractor|Plumbing\s+Contractor|"
    r"Sign\s+Contractor|Fire\s+Contractor|Contractor)\s+(.+)$",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class FortWorthReportRow:
    permit_number: str
    portal_status: Optional[str]
    licensed_contractor_name: Optional[str]
    valuation_usd: Optional[float]
    area_sqft: Optional[int]


def _extract_hidden_inputs(page_html: str) -> dict[str, str]:
    form: dict[str, str] = {}
    for m in re.finditer(r"<input\b([^>]+)>", page_html, re.IGNORECASE):
        attrs = m.group(1)
        n = re.search(r'name="([^"]+)"', attrs, re.IGNORECASE)
        t = re.search(r'type="([^"]+)"', attrs, re.IGNORECASE)
        v = re.search(r'value="([^"]*)"', attrs, re.IGNORECASE)
        if n and t and t.group(1).lower() == "hidden":
            form[n.group(1)] = html.unescape(v.group(1)) if v else ""
    return form


def _submit_cfw_report_pdf(
    sess: httpx.Client,
    *,
    report_id: int,
    extra_fields: dict[str, str],
) -> bytes:
    """Submit a CFW Accela ReportParameter form via `__EVENTTARGET=btnSave` and download its PDF."""
    param_url = _REPORT_PARAM_URL.format(report_id=report_id)
    r1 = sess.get(param_url)
    r1.raise_for_status()

    form = _extract_hidden_inputs(r1.text)
    form["__EVENTTARGET"] = "btnSave"
    form["__EVENTARGUMENT"] = ""
    form.update(extra_fields)

    r2 = sess.post(str(r1.url), data=form, headers={"Referer": str(r1.url)})
    r2.raise_for_status()

    if r2.content[:4] == b"%PDF":
        return r2.content

    m_show = re.search(r"ShowReport\.aspx[^\"'\s<>]+", r2.text, re.IGNORECASE)
    if not m_show:
        raise RuntimeError(
            f"Fort Worth reportID={report_id} did not return a ShowReport link or PDF."
        )

    r3 = sess.get(urljoin(str(r2.url), html.unescape(m_show.group(0))))
    r3.raise_for_status()
    if r3.content[:4] != b"%PDF":
        raise RuntimeError(
            f"Fort Worth ShowReport (reportID={report_id}) returned "
            f"{r3.headers.get('content-type')} instead of a PDF."
        )
    return r3.content


def _parse_int(raw: str) -> Optional[int]:
    cleaned = raw.replace(",", "").strip()
    if not cleaned or not cleaned.isdigit():
        return None
    val = int(cleaned)
    return val if val > 0 else None


def _parse_float(raw: str) -> Optional[float]:
    cleaned = raw.replace("$", "").replace(",", "").strip()
    if not cleaned:
        return None
    try:
        val = float(cleaned)
        return val if val > 0 else None
    except ValueError:
        return None


def parse_fort_worth_building_report_text(full_text: str) -> list[FortWorthReportRow]:
    """
    Parse extracted text from Fort Worth's `DEV_Web_Pbuild.pdf` (reportID=761)
    into commercial building permit rows with licensed contractor business names.
    """
    lines = [line.strip() for line in full_text.splitlines()]
    starts: list[tuple[int, str]] = []
    for idx, line in enumerate(lines):
        m = _PERMIT_LINE_RE.match(line)
        if m:
            starts.append((idx, m.group(1)))

    results: list[FortWorthReportRow] = []
    seen: set[str] = set()

    for pos, (start_idx, permit_number) in enumerate(starts):
        end_idx = starts[pos + 1][0] if pos + 1 < len(starts) else len(lines)
        block = [ln for ln in lines[start_idx + 1 : end_idx] if ln]
        if not block:
            continue

        # Locate Residential / Commercial marker before Contractor Information
        res_comm_idx: Optional[int] = None
        is_commercial = False
        for i, ln in enumerate(block):
            low = ln.lower()
            if low == "commercial":
                res_comm_idx = i
                is_commercial = True
                break
            if low == "residential":
                res_comm_idx = i
                is_commercial = False
                break
            if low.startswith("contractor"):
                break

        if not is_commercial:
            continue

        if permit_number in seen:
            continue
        seen.add(permit_number)

        # Extract Value and Sq Ft from numeric lines preceding Commercial
        area_sqft: Optional[int] = None
        valuation_usd: Optional[float] = None
        if res_comm_idx is not None:
            numeric_vals: list[str] = []
            for ln in block[:res_comm_idx]:
                if re.fullmatch(r"[\d,]+(?:\.\d+)?", ln):
                    numeric_vals.append(ln)
            # Typical order: [Sq Ft, Unit Count, Value] or [Unit Count, Value]
            if len(numeric_vals) >= 3:
                area_sqft = _parse_int(numeric_vals[0])
                valuation_usd = _parse_float(numeric_vals[-1])
            elif len(numeric_vals) == 2:
                valuation_usd = _parse_float(numeric_vals[-1])

        # Extract Contractor business name from "Contractor\nInformation:" block
        contractor_name: Optional[str] = None
        for i, ln in enumerate(block):
            if ln.lower() == "information:" and i > 0 and block[i - 1].lower() == "contractor":
                name_parts: list[str] = []
                for cand in block[i + 1 :]:
                    low_c = cand.lower()
                    if low_c in ("work", "description:", "work description:") or low_c.startswith("status:") or low_c.startswith("issued"):
                        break
                    if _STREET_OR_PO_RE.match(cand) or _PHONE_ONLY_RE.match(cand):
                        break
                    name_parts.append(cand)
                    if len(name_parts) >= 2:
                        break
                if name_parts:
                    raw_company = re.sub(r"\s+", " ", " ".join(name_parts)).strip()
                    contractor_name = _non_placeholder_company(raw_company)
                break

        # Extract Status line
        portal_status: Optional[str] = None
        for ln in reversed(block):
            ms = _STATUS_LINE_RE.match(ln)
            if ms:
                portal_status = ms.group(1).strip() or None
                break

        results.append(
            FortWorthReportRow(
                permit_number=permit_number,
                portal_status=portal_status,
                licensed_contractor_name=contractor_name,
                valuation_usd=valuation_usd,
                area_sqft=area_sqft,
            )
        )

    return results


def parse_fort_worth_building_report_pdf(pdf_bytes: bytes) -> list[FortWorthReportRow]:
    """Parse Fort Worth's `DEV_Web_Pbuild.pdf` (reportID=761) bytes into commercial rows."""
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    try:
        full_text = "\n".join(page.get_text() for page in doc)
    finally:
        doc.close()
    return parse_fort_worth_building_report_text(full_text)


def fetch_fort_worth_building_report_pdf(
    start_date: date,
    end_date: date,
    *,
    report_id: int = 761,
    timeout_seconds: float = 120.0,
    client: Optional[httpx.Client] = None,
) -> bytes:
    """Download Fort Worth's bulk Building Permits PDF (`reportID=761`) for `[start_date, end_date]`."""
    owns = client is None
    sess = client or httpx.Client(
        follow_redirects=True,
        timeout=timeout_seconds,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            )
        },
    )
    try:
        r0 = sess.get(_CAP_HOME_URL)
        r0.raise_for_status()
        return _submit_cfw_report_pdf(
            sess,
            report_id=report_id,
            extra_fields={
                "Date_718": start_date.strftime("%m/%d/%Y"),
                "Date_719": end_date.strftime("%m/%d/%Y"),
            },
        )
    finally:
        if owns:
            sess.close()


def fetch_fort_worth_building_report_rows(
    *,
    days: int = 30,
    end_date: Optional[date] = None,
    chunk_days: int = 30,
    timeout_seconds: float = 120.0,
) -> list[FortWorthReportRow]:
    """
    Fetch Fort Worth's bulk Building Permits report across `days`, automatically
    chunking into `chunk_days`-day windows so long backfills stay fast and polite.
    """
    end = end_date or date.today()
    start = end - timedelta(days=max(days, 1))
    all_rows: dict[str, FortWorthReportRow] = {}

    with httpx.Client(
        follow_redirects=True,
        timeout=timeout_seconds,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
            )
        },
    ) as sess:
        r0 = sess.get(_CAP_HOME_URL)
        r0.raise_for_status()

        cur_end = end
        while cur_end > start:
            cur_start = max(start, cur_end - timedelta(days=chunk_days))
            pdf_bytes = _submit_cfw_report_pdf(
                sess,
                report_id=761,
                extra_fields={
                    "Date_718": cur_start.strftime("%m/%d/%Y"),
                    "Date_719": cur_end.strftime("%m/%d/%Y"),
                },
            )
            for row in parse_fort_worth_building_report_pdf(pdf_bytes):
                # Keep newest window's record if a permit appears on a boundary day.
                if row.permit_number not in all_rows:
                    all_rows[row.permit_number] = row
            cur_end = cur_start - timedelta(days=1)

    return list(all_rows.values())


def parse_fort_worth_case_sheet_text(
    filing_id: str,
    full_text: str,
    *,
    record_url: Optional[str] = None,
) -> AccelaHydrationResult:
    """
    Parse Fort Worth's `CaseInformationSheet.pdf` (reportID=821) text into an
    AccelaHydrationResult (business-only; personal names, emails, and phones
    are stripped).
    """
    status_match = _CASE_STATUS_RE.search(full_text)
    portal_status = status_match.group(1).strip() if status_match else None

    # Gather contact person names and business names from CONTACTS section so we
    # can accurately extract Applicant company and strip personal names from LP rows.
    contact_persons: list[str] = []
    contact_companies: list[str] = []
    applicant_company: Optional[str] = None

    lines = [re.sub(r"\s+", " ", ln).strip() for ln in full_text.splitlines()]
    in_contacts = False
    in_lp = False
    lp_lines: list[str] = []

    for ln in lines:
        if not ln:
            continue
        upper = ln.upper()
        if upper == "CONTACTS":
            in_contacts = True
            in_lp = False
            continue
        if upper == "LICENSED PROFESSIONALS":
            in_contacts = False
            in_lp = True
            continue
        if upper in (
            "WORKFLOW STATUS",
            "FEES AND PAYMENTS",
            "SCHEDULED/PENDING INSPECTIONS",
            "RECORD DOCUMENTS AND IMAGES",
        ) or upper.startswith("PAGE "):
            in_contacts = False
            in_lp = False
            continue

        if in_contacts:
            mc = _CONTACT_LINE_RE.match(ln)
            if mc:
                role_label = mc.group(1).strip().lower()
                person = mc.group(2).strip()
                rest = _EMAIL_OR_PHONE_TAIL_RE.sub("", mc.group(3)).strip(" ,")
                if person:
                    contact_persons.append(person)
                clean_co = _clean_business_name(rest)
                if clean_co:
                    contact_companies.append(clean_co)
                    if role_label == "applicant" and applicant_company is None:
                        applicant_company = clean_co
        elif in_lp:
            lp_lines.append(ln)

    lp_name: Optional[str] = None
    lp_role: Optional[str] = None
    lp_license: Optional[str] = None

    # Join wrapped LP lines (e.g. email/phone wrapping onto the next line)
    joined_lp: list[str] = []
    for ln in lp_lines:
        if _LP_ROLE_RE.match(ln):
            joined_lp.append(ln)
        elif joined_lp:
            joined_lp[-1] = f"{joined_lp[-1]} {ln}"

    for entry in joined_lp:
        ml = _LP_ROLE_RE.match(entry)
        if not ml:
            continue
        lic = ml.group(1).strip()
        role = re.sub(r"\s+", " ", ml.group(2)).strip()
        tail = _EMAIL_OR_PHONE_TAIL_RE.sub("", ml.group(3)).strip(" ,")

        # Prefer exact prefix match against a known business name from CONTACTS.
        matched_company: Optional[str] = None
        for co in sorted(contact_companies, key=len, reverse=True):
            if tail.lower().startswith(co.lower()):
                matched_company = co
                break

        if matched_company is None:
            # Otherwise strip any known personal contact name from the end of `tail`.
            for person in sorted(contact_persons, key=len, reverse=True):
                if tail.lower().endswith(person.lower()) and len(tail) > len(person) + 1:
                    tail = tail[: -len(person)].strip(" ,")
                    break
            m_suf = _ENTITY_SUFFIX_TRAIL_RE.match(tail)
            if m_suf:
                tail = m_suf.group(1).strip(" ,")
            matched_company = tail

        clean_lp = _clean_business_name(matched_company)
        if clean_lp:
            lp_name = clean_lp
            lp_role = role
            lp_license = lic
            break

    return AccelaHydrationResult(
        filing_id=filing_id,
        portal_family="FORTWORTH_REPORT",
        portal_record_url=record_url,
        portal_status=portal_status,
        licensed_contractor_name=lp_name,
        licensed_contractor_role=lp_role,
        licensed_contractor_license=lp_license,
        applicant_company=applicant_company,
    )


def parse_fort_worth_case_sheet_pdf(
    filing_id: str,
    pdf_bytes: bytes,
    *,
    record_url: Optional[str] = None,
) -> AccelaHydrationResult:
    doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
    try:
        # Contacts, Status, and Licensed Professionals live on page 1 (or page 2 at most).
        text = "\n".join(doc[i].get_text() for i in range(min(2, len(doc))))
    finally:
        doc.close()
    return parse_fort_worth_case_sheet_text(filing_id, text, record_url=record_url)


class FortWorthReportHydrator:
    """
    Polite, session-backed Fort Worth permit hydrator using Accela's public
    Case Information Sheet (`reportID=821`) instead of Cloudflare-challenged
    `CapDetail.aspx`.
    """

    def __init__(
        self,
        *,
        delay_seconds: float = 2.0,
        timeout_seconds: float = 30.0,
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
                "User-Agent": (
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
                )
            },
        )
        self._session_ready = False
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

    def _ensure_session(self) -> None:
        if not self._session_ready:
            r0 = self._client.get(_CAP_HOME_URL)
            r0.raise_for_status()
            self._session_ready = True

    def hydrate_permit(
        self,
        filing_id: str,
        jurisdiction: str,
        permit_number: str,
    ) -> AccelaHydrationResult:
        if jurisdiction not in FORT_WORTH_AGENCIES:
            return AccelaHydrationResult(
                filing_id=filing_id,
                portal_family="UNSUPPORTED",
                last_error=f"FortWorthReportHydrator does not support {jurisdiction}",
            )

        for attempt in range(self.max_retries + 1):
            try:
                self._pace()
                self._ensure_session()
                pdf_bytes = _submit_cfw_report_pdf(
                    self._client,
                    report_id=821,
                    extra_fields={"String_811": permit_number.strip()},
                )
                return parse_fort_worth_case_sheet_pdf(filing_id, pdf_bytes)
            except (httpx.HTTPError, httpx.TimeoutException, RuntimeError) as exc:
                self._session_ready = False
                if attempt < self.max_retries:
                    time.sleep(min(2.0 ** (attempt + 1), 15.0))
                    continue
                return AccelaHydrationResult(
                    filing_id=filing_id,
                    portal_family="FORTWORTH_REPORT",
                    last_error=str(exc),
                )

        return AccelaHydrationResult(
            filing_id=filing_id,
            portal_family="FORTWORTH_REPORT",
            last_error="Exhausted retries",
        )
