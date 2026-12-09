"""
Automated DallasNow bulk Excel report fetcher & parser (Step B bulk hydration
for City of Dallas commercial building permits).

Downloads the official public `Building Active` report (reportID=8278,
Council District = ALL) in a single HTTP request (no page-by-page lookups,
no HTTP 429 risk) and extracts:
  - Record ID (permit number)
  - DallasNow Link -> exact CapDetail.aspx URL
  - Record Status
  - Valuation (backfills Dallas OpenData's ~99% blank values)
  - Applicant Business Name (business only; personal Applicant Name is skipped)
  - Parcel Number
"""

from __future__ import annotations

import html
import io
import re
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import dataclass
from typing import Optional
from urllib.parse import urljoin

import httpx

from municipal_intel.adapters.hydrators.accela import _non_placeholder_company

_XLSX_NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
_CAP_HOME_URL = "https://aca-prod.accela.com/DALLASTX/Cap/CapHome.aspx?module=Building&TabName=Building"
_REPORT_PARAM_URL = (
    "https://aca-prod.accela.com/DALLASTX/Report/ReportParameter.aspx"
    "?module=Building&reportID={report_id}&reportType=LINK_REPORT_LIST"
)
_LINK_ID_RE = re.compile(r"^([A-Z0-9]+)-([A-Z0-9]+)-([A-Z0-9]+)$")
_COL_LETTERS_RE = re.compile(r"^([A-Z]+)")


@dataclass(frozen=True)
class DallasReportRow:
    permit_number: str
    portal_record_url: Optional[str]
    portal_status: Optional[str]
    applicant_company: Optional[str]
    valuation_usd: Optional[float]
    parcel_key: Optional[str]


def dallasnow_url_from_link_id(link_id: str) -> Optional[str]:
    """Convert DallasNow Link token (e.g. 'REC26-00000-02TI4') to a direct CapDetail URL."""
    m = _LINK_ID_RE.match(link_id.strip())
    if not m:
        return None
    c1, c2, c3 = m.groups()
    return (
        "https://aca-prod.accela.com/DALLASTX/Cap/CapDetail.aspx"
        f"?Module=Building&TabName=Building&capID1={c1}&capID2={c2}&capID3={c3}&agencyCode=DALLASTX"
    )


def _col_index(cell_ref: str) -> int:
    m = _COL_LETTERS_RE.match(cell_ref)
    if not m:
        return 0
    idx = 0
    for ch in m.group(1):
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def _parse_float(raw: str) -> Optional[float]:
    cleaned = raw.replace("$", "").replace(",", "").strip()
    if not cleaned:
        return None
    try:
        val = float(cleaned)
        return val if val > 0 else None
    except ValueError:
        return None


def parse_dallas_report_xlsx(xlsx_bytes: bytes) -> list[DallasReportRow]:
    """Parse a DallasNow Building Active / Submitted / Issued .xlsx file into commercial rows."""
    with zipfile.ZipFile(io.BytesIO(xlsx_bytes)) as zf:
        shared: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            t_tag = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"
            for si in root.findall("m:si", _XLSX_NS):
                shared.append("".join(el.text or "" for el in si.iter(t_tag)))

        sheet_name = next(
            (n for n in sorted(zf.namelist()) if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")),
            None,
        )
        if sheet_name is None:
            return []

        sheet_root = ET.fromstring(zf.read(sheet_name))
        t_tag = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}t"

        header_map: dict[str, int] = {}
        results: list[DallasReportRow] = []

        for row_el in sheet_root.findall(".//m:sheetData/m:row", _XLSX_NS):
            cells: dict[int, str] = {}
            for c_el in row_el.findall("m:c", _XLSX_NS):
                ref = c_el.attrib.get("r", "")
                col = _col_index(ref) if ref else len(cells)
                ctype = c_el.attrib.get("t")
                v_el = c_el.find("m:v", _XLSX_NS)
                if v_el is None:
                    is_el = c_el.find("m:is", _XLSX_NS)
                    val = "".join(x.text or "" for x in is_el.iter(t_tag)) if is_el is not None else ""
                elif ctype == "s" and v_el.text and v_el.text.isdigit():
                    s_idx = int(v_el.text)
                    val = shared[s_idx] if s_idx < len(shared) else ""
                else:
                    val = v_el.text or ""
                val = val.strip()
                if val:
                    cells[col] = val

            if not cells:
                continue

            if not header_map:
                lower_vals = {re.sub(r"\s+", " ", v).lower(): k for k, v in cells.items()}
                if "record id" in lower_vals and "record status" in lower_vals:
                    header_map = lower_vals
                continue

            rec_type = cells.get(header_map.get("record type", -1), "")
            if "commercial" not in rec_type.lower():
                continue

            permit_number = cells.get(header_map.get("record id", -1), "").strip()
            if not permit_number:
                continue

            link_id = cells.get(header_map.get("dallasnow link", -1), "")
            status = cells.get(header_map.get("record status", -1), "").strip() or None
            biz_raw = cells.get(header_map.get("applicant business name", -1), "")
            val_raw = cells.get(header_map.get("valuation", -1), "")
            parcel_raw = cells.get(header_map.get("parcel number", -1), "").strip()
            if not parcel_raw or parcel_raw.upper() == "(BLANK)":
                parcel_key = None
            else:
                parcel_key = parcel_raw

            results.append(
                DallasReportRow(
                    permit_number=permit_number,
                    portal_record_url=dallasnow_url_from_link_id(link_id),
                    portal_status=status,
                    applicant_company=_non_placeholder_company(biz_raw),
                    valuation_usd=_parse_float(val_raw),
                    parcel_key=parcel_key,
                )
            )

    return results


def fetch_dallas_active_report_xlsx(
    *,
    report_id: int = 8278,
    timeout_seconds: float = 120.0,
    client: Optional[httpx.Client] = None,
) -> bytes:
    """Download DallasNow's Building Active Excel report (all council districts) in one session."""
    owns = client is None
    sess = client or httpx.Client(
        follow_redirects=True,
        timeout=timeout_seconds,
        headers={"User-Agent": "Mozilla/5.0 (compatible; MinLane/1.0; +https://minlane.com)"},
    )
    try:
        r0 = sess.get(_CAP_HOME_URL)
        r0.raise_for_status()

        param_url = _REPORT_PARAM_URL.format(report_id=report_id)
        r1 = sess.get(param_url)
        r1.raise_for_status()

        form: dict[str, str] = {}
        for m in re.finditer(r"<input\b([^>]+)>", r1.text, re.IGNORECASE):
            attrs = m.group(1)
            n = re.search(r'name="([^"]+)"', attrs)
            t = re.search(r'type="([^"]+)"', attrs)
            v = re.search(r'value="([^"]*)"', attrs)
            if n and t and t.group(1).lower() in ("hidden", "submit"):
                form[n.group(1)] = html.unescape(v.group(1)) if v else ""

        m_all = re.search(
            r'<select[^>]+name="([^"]+)"[^>]*>.*?<option[^>]+value="([^"]*)"[^>]*>\s*ALL\s*</option>',
            r1.text,
            re.IGNORECASE | re.DOTALL,
        )
        if m_all:
            form[m_all.group(1)] = html.unescape(m_all.group(2))

        r2 = sess.post(str(r1.url), data=form, headers={"Referer": str(r1.url)})
        r2.raise_for_status()

        if r2.content[:2] == b"PK":
            return r2.content

        m_show = re.search(r"ShowReport\.aspx[^\"'\s<>]+", r2.text)
        if not m_show:
            raise RuntimeError("DallasNow report form did not return a ShowReport link or xlsx file.")

        r3 = sess.get(urljoin(str(r2.url), html.unescape(m_show.group(0))))
        r3.raise_for_status()
        if r3.content[:2] != b"PK":
            raise RuntimeError(
                f"DallasNow ShowReport returned {r3.headers.get('content-type')} instead of an xlsx file."
            )
        return r3.content
    finally:
        if owns:
            sess.close()
