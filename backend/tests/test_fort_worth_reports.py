"""Focused tests for Fort Worth Accela PDF report parsers (reportID=761 & 821)."""

from datetime import date, datetime, timezone

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from municipal_intel.adapters.hydrators.fort_worth_reports import (
    FortWorthReportRow,
    parse_fort_worth_building_report_text,
    parse_fort_worth_case_sheet_text,
)
from municipal_intel.domain.models import PermitFiling, PermitSourceSystem
from municipal_intel.persistence.repository import MetroRepository
from municipal_intel.persistence.tables import Base, ContractorTable, PermitHydrationTable


_SAMPLE_761_TEXT = """
Building Permits  12/11/2026 - 12/18/2026
PB25-16534
7100 S HULEN ST
Education
3005
0
450000
A
Commercial
Contractor
Information:
RDD CONSTRUCTION
320 Little School Rd Kennedale TX
76060
8175131282
Work
Description:
ADDING 2946 SQ FT TO EXISTING BUILDING
Issued : 12/11/2026
Status: Issued
PB26-14916
1344 E JESSAMINE ST
Single Family Residence
1560
1
185000
N
Residential
Contractor
Information:
NEWPAD BUILDING COMPANY
P.O. Box 101654 Fort Worth TX
76185
Status: Issued
PB26-15591
9501 ASPHALT DR
Storage
116559
0
200000
R
Commercial
Contractor
Information:
CLUNE CONSTRUCTION
COMPANY, L.P.
10 SOUTH RIVERSIDE PLAZA
Status: Issued
PB26-15999
100 MAIN ST
Retail
5000
0
300000
R
Commercial
Contractor
Information:
OUT TO BID
Status: Pending
"""


_SAMPLE_821_ISSUED = """
Case No: PB26-15591
Open Date: 11/24/2026
Status: Issued
Age: 24 Days
CONTACTS
Applicant Winston Services, Winston Services, Inc. submittals@winstonservices.com, 817-496-9396
Site Contact BRIAN O'SHEA, CLUNE CONSTRUCTION COMPANY, L.P. RISK_MANAGEMENT@CLUNEGC.COM, 312--72-6-61
LICENSED PROFESSIONALS
RB021953 Bldg - Contractor CLUNE CONSTRUCTION COMPANY, L.P. BRIAN O'SHEA
RISK_MANAGEMENT@CLUNEGC.COM 312--726-61
Page 1 of 8
"""


_SAMPLE_821_PENDING_OTB = """
Case No: PB26-15867
Open Date: 12/7/2026
Status: Pending
Age: 11 Days
CONTACTS
Applicant Charles Liu, Infini-construction cliu@infini-construction.com, 713-291-0851
LICENSED PROFESSIONALS
OTB Contractor OUT TO BID devcustomerservice@fortworthtexas.gov
Page 1 of 3
"""


def test_parse_761_filters_commercial_and_extracts_multiline_gc() -> None:
    rows = parse_fort_worth_building_report_text(_SAMPLE_761_TEXT)
    assert [r.permit_number for r in rows] == ["PB25-16534", "PB26-15591", "PB26-15999"]

    by_num = {r.permit_number: r for r in rows}
    assert by_num["PB25-16534"].licensed_contractor_name == "RDD CONSTRUCTION"
    assert by_num["PB25-16534"].portal_status == "Issued"
    assert by_num["PB25-16534"].valuation_usd == 450000.0
    assert by_num["PB25-16534"].area_sqft == 3005

    assert by_num["PB26-15591"].licensed_contractor_name == "CLUNE CONSTRUCTION COMPANY, L.P."
    assert by_num["PB26-15999"].licensed_contractor_name is None
    assert by_num["PB26-15999"].portal_status == "Pending"


def test_parse_821_extracts_business_only_gc_and_applicant() -> None:
    res = parse_fort_worth_case_sheet_text("filing-1", _SAMPLE_821_ISSUED)
    assert res.portal_family == "FORTWORTH_REPORT"
    assert res.portal_status == "Issued"
    assert res.licensed_contractor_name == "CLUNE CONSTRUCTION COMPANY, L.P."
    assert res.licensed_contractor_role == "Bldg - Contractor"
    assert res.licensed_contractor_license == "RB021953"
    assert res.applicant_company == "Winston Services, Inc."

    res_otb = parse_fort_worth_case_sheet_text("filing-2", _SAMPLE_821_PENDING_OTB)
    assert res_otb.portal_status == "Pending"
    assert res_otb.licensed_contractor_name is None
    assert res_otb.applicant_company == "Infini-construction"

    res_edge = parse_fort_worth_case_sheet_text(
        "filing-3",
        "Status: Awaiting Client Reply\nCONTACTS\nApplicant Jane Doe, 419-953-3431\n"
        "LICENSED PROFESSIONALS\nRB9999 Bldg - Contractor RENOVO CONSTRUCTION, LLC Adam William Ifshin (97-2)201-2\n",
    )
    assert res_edge.applicant_company is None
    assert res_edge.licensed_contractor_name == "RENOVO CONSTRUCTION, LLC"


def test_apply_fort_worth_report_rows_persists_hydration_and_contractor() -> None:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    sf = sessionmaker(bind=engine)
    repo = MetroRepository(sf)

    filing = PermitFiling(
        filing_id="fw-1",
        source=PermitSourceSystem.CITY_OPEN_DATA,
        external_permit_number="PB26-15591",
        permit_type_raw="Commercial Building Permit",
        is_building_permit=True,
        status="Pending",
        filed_date=date(2026, 12, 1),
        raw_street_address="9501 ASPHALT DR",
        normalized_address_key="9501 ASPHALT DR|FORT WORTH|TX",
        city="Fort Worth",
        state="TX",
        source_url="https://data.fortworthtexas.gov/",
        valuation_usd=None,
        area_sqft=None,
        ingested_at=datetime.now(timezone.utc),
    )
    repo.save_source_fetch(PermitSourceSystem.CITY_OPEN_DATA, {"Fort Worth"}, [filing], [])

    matched, with_gc, val_filled = repo.apply_fort_worth_report_rows(
        [
            FortWorthReportRow(
                permit_number="PB26-15591",
                portal_status="Issued",
                licensed_contractor_name="CLUNE CONSTRUCTION COMPANY, L.P.",
                valuation_usd=200000.0,
                area_sqft=116559,
            )
        ]
    )
    assert (matched, with_gc, val_filled) == (1, 1, 1)

    with sf() as session:
        hyd = session.get(PermitHydrationTable, "fw-1")
        assert hyd is not None
        assert hyd.portal_family == "FORTWORTH_REPORT"
        assert hyd.portal_status == "Issued"
        assert hyd.licensed_contractor_name == "CLUNE CONSTRUCTION COMPANY, L.P."
        assert hyd.last_error is None
        contractor = session.get(ContractorTable, hyd.contractor_id)
        assert contractor is not None
        assert contractor.company_name == "CLUNE CONSTRUCTION COMPANY, L.P."
