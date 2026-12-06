"""Focused tests for Step B Accela permit hydration and contractor caching."""

from datetime import datetime, timezone

from sqlalchemy import text

from municipal_intel.adapters.hydrators.accela import (
    AccelaHydrationResult,
    normalize_company_name,
    parse_accela_detail_html,
)
from municipal_intel.domain.models import PermitFiling, PermitSourceSystem
from municipal_intel.engine.address_normalizer import normalize_address
from municipal_intel.engine.permit_joiner import join_permits_into_projects
from municipal_intel.persistence.db import create_db_engine, create_session_factory
from municipal_intel.persistence.repository import SOURCE_STATE_IN_WINDOW, MetroRepository
from municipal_intel.persistence.tables import Base

# Real Fort Worth Accela CapDetail HTML structure (PB26-15661, personal info redacted).
FW_DETAIL_HTML = """
<h1><span>Record Status:</span>&nbsp;<span id="ctl00_PlaceHolderMain_lblRecordStatus">Incomplete Submittal</span></h1>
<h1><span>Applicant:</span></h1><span class="ACA_SmLabel"><table class='table_child'><tr>
<td class='td_child_left'></td><td><div class='ACA_TabRow'>
<span class='contactinfo_firstname'>JANE </span><span class='contactinfo_lastname'>DOE </span><br/>
<span class='contactinfo_businessname'>COMMERCE CONSTRUCTION CO. LP.</span><br/>
</div></td></tr></table></span>
<h1><span>Licensed Professional:</span></h1><span class="ACA_SmLabel"><table id='tbl_licensedps' class='table_child'>
<tr><td class='td_child_left'></td><td>JOHN SMITH <br/>
COMMERCE CONSTRUCTION CO LP<br/>
40455577<br/>
131 E EXCHANGE AVE<br/>
Fort Worth, TX, 76164<br/>
<table><tr><td>Home Phone:</td><td><div>5550001111</div></td></tr></table>
Bldg - Contractor  RB012595<br/>
</td></tr></table></span>
"""

# Real DallasNow Accela CapDetail HTML structure (COM-NEW-26-000388: status only, no LP).
DALLAS_DENIED_HTML = """
<h1><span>Record Status:</span>&nbsp;<span id="ctl00_PlaceHolderMain_lblRecordStatus">Closed - Denied</span></h1>
<div>4619 MUNGER AVE Dallas TX 75204</div>
"""


def test_parse_fort_worth_detail_extracts_business_and_role_without_personal_pii():
    url = "https://aca-prod.accela.com/CFW/Cap/CapDetail.aspx?capID1=26DEV&capID2=00000&capID3=01JMY"
    res = parse_accela_detail_html("fw:1", "ACCELA_CFW", FW_DETAIL_HTML, url)
    assert res.portal_record_url == url
    assert res.portal_status == "Incomplete Submittal"
    assert res.licensed_contractor_name == "COMMERCE CONSTRUCTION CO LP"
    assert res.licensed_contractor_role == "Bldg - Contractor"
    assert res.licensed_contractor_license == "RB012595"
    assert res.applicant_company == "COMMERCE CONSTRUCTION CO. LP."
    # Never leaks personal names or phone numbers into stored fields.
    for val in (res.licensed_contractor_name, res.applicant_company, res.licensed_contractor_role):
        assert val is None or ("JOHN" not in val and "JANE" not in val and "555" not in val)


def test_parse_dallas_detail_extracts_closed_denied_status():
    url = "https://aca-prod.accela.com/DALLASTX/Cap/CapDetail.aspx?capID1=REC26&capID2=00000&capID3=02S01"
    res = parse_accela_detail_html("dal:1", "ACCELA_DALLASTX", DALLAS_DENIED_HTML, url)
    assert res.portal_status == "Closed - Denied"
    assert res.licensed_contractor_name is None
    assert res.applicant_company is None


def test_hydration_queue_caches_contractor_and_feeds_build_leads(tmp_path):
    engine = create_db_engine(f"sqlite:///{tmp_path / 'hyd.db'}")
    Base.metadata.create_all(engine)
    repo = MetroRepository(create_session_factory(engine))

    filing = PermitFiling(
        filing_id="CITY_OPEN_DATA:Fort Worth:PB26-99999:100 main st",
        source=PermitSourceSystem.CITY_OPEN_DATA,
        external_permit_number="PB26-99999",
        permit_type_raw="Commercial Building Permit",
        is_building_permit=True,
        status="Issued",
        filed_date=datetime.now(timezone.utc),
        raw_street_address="100 Main St",
        normalized_address_key=normalize_address("100 Main St"),
        city="Fort Worth",
        state="TX",
        zip_code="76102",
        valuation_usd=500_000,
        source_url="https://data.fortworthtexas.gov/",
    )
    repo.save_source_fetch(PermitSourceSystem.CITY_OPEN_DATA, {"Fort Worth"}, [filing], [])

    # Step B queue picks it up before hydration.
    queue = repo.filings_needing_hydration({"Fort Worth"}, limit=10)
    assert queue == [(filing.filing_id, "Fort Worth, TX", "PB26-99999")]

    detail_url = "https://aca-prod.accela.com/CFW/Cap/CapDetail.aspx?capID1=26DEV&capID2=00000&capID3=99999"
    repo.save_hydration(
        AccelaHydrationResult(
            filing_id=filing.filing_id,
            portal_family="ACCELA_CFW",
            portal_record_url=detail_url,
            portal_status="Issued",
            licensed_contractor_name="COMMERCE CONSTRUCTION CO LP",
            licensed_contractor_role="Bldg - Contractor",
            licensed_contractor_license="RB012595",
            applicant_company="COMMERCE CONSTRUCTION CO. LP.",
        )
    )

    # Once hydrated and fresh, it leaves the queue.
    assert repo.filings_needing_hydration({"Fort Worth"}, limit=10) == []

    # Contractor profile is cached in `contractors`.
    with engine.connect() as conn:
        row = conn.execute(text("SELECT contractor_id, company_name, license_number FROM contractors")).one()
        assert row == (f"{normalize_company_name('COMMERCE CONSTRUCTION CO LP')}|RB012595", "COMMERCE CONSTRUCTION CO LP", "RB012595")

    # stored_filings merges hydrated contractor + exact detail URL so build-leads needs zero network calls.
    [(_, hydrated_filing, state)] = repo.stored_filings({"Fort Worth"})
    assert state == SOURCE_STATE_IN_WINDOW
    assert hydrated_filing.contractor_raw == "COMMERCE CONSTRUCTION CO LP"
    assert hydrated_filing.source_url == detail_url
    projects, _ = join_permits_into_projects([hydrated_filing])
    assert projects[0].contractor_raw == "COMMERCE CONSTRUCTION CO LP"
