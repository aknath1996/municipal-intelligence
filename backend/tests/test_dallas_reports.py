"""Focused tests for DallasNow bulk Excel report parsing and Neon hydration."""

import io
import zipfile
from datetime import datetime, timezone

from sqlalchemy import text

from municipal_intel.adapters.hydrators.dallas_reports import (
    dallasnow_url_from_link_id,
    parse_dallas_report_xlsx,
)
from municipal_intel.domain.models import PermitFiling, PermitSourceSystem
from municipal_intel.engine.address_normalizer import normalize_address
from municipal_intel.persistence.db import create_db_engine, create_session_factory
from municipal_intel.persistence.repository import MetroRepository
from municipal_intel.persistence.tables import Base


def _mini_xlsx(rows: list[list[str]]) -> bytes:
    """Build a minimal valid .xlsx using inline strings for hermetic unit testing."""
    buf = io.BytesIO()
    row_xml = []
    for r_idx, cols in enumerate(rows, start=1):
        cells = []
        for c_idx, val in enumerate(cols):
            col_letter = chr(ord("A") + c_idx)
            cells.append(f'<c r="{col_letter}{r_idx}" t="inlineStr"><is><t>{val}</t></is></c>')
        row_xml.append(f'<row r="{r_idx}">{"".join(cells)}</row>')
    sheet = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<sheetData>{"".join(row_xml)}</sheetData></worksheet>'
    )
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("xl/worksheets/sheet1.xml", sheet)
    return buf.getvalue()


def test_parse_dallas_report_extracts_commercial_business_valuation_and_url():
    xlsx = _mini_xlsx([
        ["Search By Council District Building - Active"],
        [
            "Record Type", "Record ID", "DallasNow Link", "Record Status",
            "Valuation", "Applicant Name", "Applicant Business Name", "Parcel Number",
        ],
        [
            "Commercial Alteration Addition Permit", "COM-ALT-ADD-26-002904", "REC26-00000-02TI4",
            "Inspection Phase", "150000.00", "John Personal", "DNG Construction", "00000366506400000",
        ],
        [
            "Residential New Construction Permit", "RES-NEW-26-000001", "REC26-00000-00001",
            "Inspection Phase", "400000.00", "Home Builder", "Home LLC", "000001",
        ],
    ])
    parsed = parse_dallas_report_xlsx(xlsx)
    assert len(parsed) == 1
    row = parsed[0]
    assert row.permit_number == "COM-ALT-ADD-26-002904"
    assert row.portal_status == "Inspection Phase"
    assert row.applicant_company == "DNG Construction"
    assert row.valuation_usd == 150_000.0
    assert row.parcel_key == "00000366506400000"
    assert row.portal_record_url == dallasnow_url_from_link_id("REC26-00000-02TI4")
    assert "capID1=REC26&capID2=00000&capID3=02TI4" in (row.portal_record_url or "")


def test_apply_dallas_report_rows_hydrates_applicant_and_backfills_valuation(tmp_path):
    engine = create_db_engine(f"sqlite:///{tmp_path / 'dal.db'}")
    Base.metadata.create_all(engine)
    repo = MetroRepository(create_session_factory(engine))

    filing = PermitFiling(
        filing_id="DALLAS_OPENDATA:COM-ALT-ADD-26-002904",
        source=PermitSourceSystem.DALLAS_OPENDATA,
        external_permit_number="COM-ALT-ADD-26-002904",
        permit_type_raw="Commercial Alteration Addition Permit",
        is_building_permit=True,
        status=None,
        filed_date=datetime.now(timezone.utc),
        raw_street_address="8350 N CENTRAL EXPY",
        normalized_address_key=normalize_address("8350 N CENTRAL EXPY"),
        city="Dallas",
        state="TX",
        zip_code="75206",
        valuation_usd=None,
        area_sqft=3000.0,
        source_url="https://www.dallasopendata.com/Services/Building-Permits/e7gq-4sah",
    )
    repo.save_source_fetch(PermitSourceSystem.DALLAS_OPENDATA, {"Dallas"}, [filing], [])

    rows = parse_dallas_report_xlsx(_mini_xlsx([
        ["Record Type", "Record ID", "DallasNow Link", "Record Status", "Valuation", "Applicant Business Name", "Parcel Number"],
        ["Commercial Alteration Addition Permit", "COM-ALT-ADD-26-002904", "REC26-00000-02TI4", "Inspection Phase", "150000", "DNG Construction", "00000366506400000"],
    ]))
    matched, with_app, val_filled = repo.apply_dallas_report_rows(rows)
    assert (matched, with_app, val_filled) == (1, 1, 1)

    with engine.connect() as conn:
        h = conn.execute(text("SELECT portal_status, applicant_company, portal_record_url FROM permit_hydration")).one()
        assert h[0] == "Inspection Phase"
        assert h[1] == "DNG Construction"
        assert "CapDetail.aspx" in h[2]
        f = conn.execute(text("SELECT valuation_usd, parcel_key FROM permits_and_filings")).one()
        assert f == (150_000.0, "00000366506400000")
