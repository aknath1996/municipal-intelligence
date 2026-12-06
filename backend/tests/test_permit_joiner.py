from datetime import datetime, timedelta, timezone

from municipal_intel.domain.models import LeadStage, PermitFiling, PermitSourceSystem
from municipal_intel.engine.address_normalizer import normalize_address
from municipal_intel.engine.permit_joiner import join_permits_into_projects

NOW = datetime(2026, 12, 5, tzinfo=timezone.utc)
ADDRESS = "2900 Walnut Hill Ln Ste:100"
KEY = normalize_address(ADDRESS)


def _filing(
    filing_id: str,
    permit_type_raw: str,
    is_building_permit: bool = False,
    trade: str | None = None,
    days_ago: int = 10,
    valuation_usd: float | None = 250_000,
    address: str = ADDRESS,
) -> PermitFiling:
    return PermitFiling(
        filing_id=filing_id,
        source=PermitSourceSystem.DALLAS_OPENDATA,
        external_permit_number=filing_id,
        permit_type_raw=permit_type_raw,
        trade=trade,
        is_building_permit=is_building_permit,
        filed_date=NOW - timedelta(days=days_ago),
        raw_street_address=address,
        normalized_address_key=normalize_address(address),
        city="Dallas",
        valuation_usd=valuation_usd,
        source_url="https://www.dallasopendata.com/Services/Building-Permits/e7gq-4sah",
    )


def test_building_permit_with_no_trade_permits_raises_all_watched_leads():
    filings = [_filing("1", "Building (BU) Commercial  Finish Out", is_building_permit=True, days_ago=10)]

    projects, leads = join_permits_into_projects(filings, as_of=NOW)

    assert len(projects) == 1
    assert projects[0].normalized_address_key == KEY
    lead_trades = {lead.trade for lead in leads}
    assert lead_trades == {"COMMERCIAL_HVAC", "ELECTRICAL_UPGRADE", "PLUMBING"}
    assert all(lead.is_active for lead in leads)
    assert all(1 <= lead.priority_score <= 100 for lead in leads)


def test_matching_trade_permit_suppresses_only_that_trades_lead():
    filings = [
        _filing("1", "Building (BU) Commercial  Finish Out", is_building_permit=True, days_ago=10),
        _filing("2", "Commercial Mechanical Permit", trade="COMMERCIAL_HVAC", days_ago=8),
    ]

    _, leads = join_permits_into_projects(filings, as_of=NOW)

    lead_trades = {lead.trade for lead in leads}
    assert "COMMERCIAL_HVAC" not in lead_trades
    assert lead_trades == {"ELECTRICAL_UPGRADE", "PLUMBING"}


def test_trade_permit_before_latest_building_permit_does_not_suppress_lead():
    filings = [
        _filing(
            "old-mechanical",
            "Commercial Mechanical Permit",
            trade="COMMERCIAL_HVAC",
            days_ago=20,
        ),
        _filing(
            "new-building",
            "Building (BU) Commercial  Finish Out",
            is_building_permit=True,
            days_ago=10,
        ),
    ]

    _, leads = join_permits_into_projects(filings, as_of=NOW)

    assert "COMMERCIAL_HVAC" in {lead.trade for lead in leads}


def test_all_watched_trades_present_raises_no_leads():
    filings = [
        _filing("1", "Building (BU) Commercial  Finish Out", is_building_permit=True, days_ago=10),
        _filing("2", "Commercial Mechanical Permit", trade="COMMERCIAL_HVAC", days_ago=8),
        _filing("3", "Commercial Electrical Permit", trade="ELECTRICAL_UPGRADE", days_ago=8),
        _filing("4", "Commercial Plumbing Permit", trade="PLUMBING", days_ago=8),
    ]

    _, leads = join_permits_into_projects(filings, as_of=NOW)

    assert leads == []


def test_building_permit_too_fresh_is_not_flagged_yet():
    filings = [_filing("1", "Building (BU) Commercial  Finish Out", is_building_permit=True, days_ago=2)]

    _, leads = join_permits_into_projects(filings, as_of=NOW, min_days_since_building_permit=5)

    assert leads == []


def test_building_permit_too_stale_is_no_longer_flagged():
    filings = [_filing("1", "Building (BU) Commercial  Finish Out", is_building_permit=True, days_ago=300)]

    _, leads = join_permits_into_projects(filings, as_of=NOW, max_days_since_building_permit=180)

    assert leads == []


def test_no_building_permit_raises_no_leads():
    filings = [_filing("1", "Commercial Roofing Permit", trade="ROOFING", days_ago=10)]

    projects, leads = join_permits_into_projects(filings, as_of=NOW)

    assert len(projects) == 1
    assert leads == []


def test_empty_address_key_filings_are_skipped_entirely():
    filings = [_filing("1", "Building (BU) Commercial  Finish Out", is_building_permit=True, address="   ")]

    projects, leads = join_permits_into_projects(filings, as_of=NOW)

    assert projects == []
    assert leads == []


def test_different_addresses_produce_separate_projects():
    filings = [
        _filing("1", "Building (BU) Commercial  Finish Out", is_building_permit=True, address="100 Main St"),
        _filing("2", "Building (BU) Commercial  Finish Out", is_building_permit=True, address="200 Main St"),
    ]

    projects, _ = join_permits_into_projects(filings, as_of=NOW)

    assert len(projects) == 2
    assert {p.normalized_address_key for p in projects} == {
        normalize_address("100 Main St"),
        normalize_address("200 Main St"),
    }


def test_same_address_in_two_cities_stays_two_jobs():
    plano = _filing("1", "Building (BU) Commercial  Finish Out", is_building_permit=True, address="100 Main St")
    frisco = plano.model_copy(update={"filing_id": "2", "external_permit_number": "2", "city": "Frisco"})
    # A plumbing permit in Frisco must not suppress the Plano job's plumbing lead.
    frisco_plumbing = frisco.model_copy(
        update={"filing_id": "3", "is_building_permit": False, "trade": "PLUMBING", "permit_type_raw": "Plumbing"}
    )

    projects, leads = join_permits_into_projects([plano, frisco, frisco_plumbing], as_of=NOW)

    assert sorted(p.jurisdiction for p in projects) == ["Dallas, TX", "Frisco, TX"]
    dallas_id = next(p.project_id for p in projects if p.jurisdiction == "Dallas, TX")
    assert "PLUMBING" in {lead.trade for lead in leads if lead.project_id == dallas_id}


def test_higher_valuation_and_fresher_permit_scores_higher():
    fresh_filings = [
        _filing(
            "1",
            "Building (BU) Commercial  Finish Out",
            is_building_permit=True,
            days_ago=6,
            valuation_usd=1_000_000,
            address="300 Main St",
        )
    ]
    stale_filings = [
        _filing(
            "2",
            "Building (BU) Commercial  Finish Out",
            is_building_permit=True,
            days_ago=89,
            valuation_usd=100_000,
            address="400 Main St",
        )
    ]

    _, fresh_leads = join_permits_into_projects(fresh_filings, as_of=NOW)
    _, stale_leads = join_permits_into_projects(stale_filings, as_of=NOW)

    assert fresh_leads[0].priority_score > stale_leads[0].priority_score


def test_project_summary_uses_latest_known_valuation_and_area():
    filings = [
        _filing(
            "older-building",
            "Building (BU) Commercial  Finish Out",
            is_building_permit=True,
            days_ago=20,
            valuation_usd=900_000,
        ).model_copy(update={"area_sqft": 12_000}),
        _filing(
            "newer-building",
            "Building (BU) Commercial  Finish Out",
            is_building_permit=True,
            days_ago=10,
            valuation_usd=200_000,
        ).model_copy(update={"area_sqft": 2_000}),
        _filing(
            "newer-trade",
            "Commercial Mechanical Permit",
            trade="COMMERCIAL_HVAC",
            days_ago=5,
            valuation_usd=5_000,
        ).model_copy(update={"area_sqft": 300}),
    ]

    projects, _ = join_permits_into_projects(filings, as_of=NOW)

    assert projects[0].latest_valuation_usd == 200_000
    assert projects[0].latest_area_sqft == 2_000


def _tdlr(filing_id: str, days_ago: int, valuation_usd: float = 600_000) -> PermitFiling:
    return _filing(
        filing_id, "TDLR TABS Registration - New Construction", days_ago=days_ago,
        valuation_usd=valuation_usd,
    ).model_copy(update={"source": PermitSourceSystem.TDLR_TABS, "zip_code": "75225"})


def test_tdlr_registration_without_building_permit_raises_early_stage_leads():
    projects, leads = join_permits_into_projects(
        [_tdlr("tabs", days_ago=0), _filing("mech", "Commercial Mechanical Permit", trade="COMMERCIAL_HVAC", days_ago=0)],
        as_of=NOW,
    )

    assert projects[0].latest_valuation_usd == 600_000
    assert projects[0].zip_code == "75225"
    assert {lead.trade for lead in leads} == {"ELECTRICAL_UPGRADE", "PLUMBING"}
    assert {lead.lead_stage for lead in leads} == {LeadStage.EARLY_TDLR_REGISTRATION}
    assert all(lead.days_since_building_permit is None for lead in leads)
    assert "registered with TDLR 0 days ago" in leads[0].estimated_scope_summary


def test_building_permit_supersedes_tdlr_early_stage_with_same_lead_ids():
    tdlr_only = [_tdlr("tabs", days_ago=30)]
    with_building = tdlr_only + [
        _filing("1", "Building (BU) Commercial  Finish Out", is_building_permit=True, days_ago=10)
    ]

    _, early = join_permits_into_projects(tdlr_only, as_of=NOW)
    projects, leads = join_permits_into_projects(with_building, as_of=NOW)

    assert {lead.lead_id for lead in leads} == {lead.lead_id for lead in early}
    assert {lead.lead_stage for lead in leads} == {LeadStage.MISSING_TRADE_PERMIT}
    assert projects[0].latest_valuation_usd == 250_000


def test_stale_tdlr_registration_raises_no_leads():
    _, leads = join_permits_into_projects(
        [_tdlr("tabs", days_ago=200)], as_of=NOW, max_days_since_building_permit=180
    )

    assert leads == []


def test_missing_value_ranks_by_size_and_summary_states_size():
    sized = _filing(
        "1", "Commercial Alteration Addition Permit", is_building_permit=True, days_ago=10,
        valuation_usd=None,
    ).model_copy(update={"area_sqft": 12_000})
    unsized = _filing(
        "2", "Commercial Alteration Addition Permit", is_building_permit=True, days_ago=10,
        valuation_usd=None, address="999 Other St",
    )

    _, leads = join_permits_into_projects([sized, unsized], as_of=NOW)
    by_address = {lead.project_id.split(":")[1]: lead for lead in leads}

    sized_lead = next(lead for key, lead in by_address.items() if key.startswith("2900"))
    unsized_lead = next(lead for key, lead in by_address.items() if key.startswith("999"))
    assert sized_lead.priority_score > unsized_lead.priority_score
    assert sized_lead.estimated_scope_summary.startswith("12,000 sq ft Commercial Alteration")


def test_trade_timing_is_per_city_and_needs_enough_samples():
    from municipal_intel.persistence.repository import compute_trade_timing

    start = NOW - timedelta(days=100)
    rows = []
    for i in range(5):  # Dallas: plumbing 10, 20, 30, 40, 50 days after the building permit
        rows.append(("Dallas, TX", f"d{i}", None, True, start))
        rows.append(("Dallas, TX", f"d{i}", "PLUMBING", False, start + timedelta(days=10 * (i + 1))))
        rows.append(("Dallas, TX", f"d{i}", "PLUMBING", False, start - timedelta(days=5)))  # before: ignored
    rows.append(("Plano, TX", "p0", None, True, start))
    rows.append(("Plano, TX", "p0", "PLUMBING", False, start + timedelta(days=3)))

    timing = compute_trade_timing(rows, min_samples=5)

    assert timing == {("Dallas, TX", "PLUMBING"): (30.0, 40.0, 5)}

def test_city_without_trade_permits_raises_weaker_unknown_status_leads():
    building = _filing("1", "Building (BU) Commercial  Finish Out", is_building_permit=True, days_ago=10)

    _, verified = join_permits_into_projects([building], as_of=NOW)
    _, unverified = join_permits_into_projects(
        [building], as_of=NOW, cities_without_trade_permits={"Dallas, TX"}
    )

    assert {lead.lead_stage for lead in unverified} == {LeadStage.NEW_COMMERCIAL_PERMIT}
    assert {lead.trade for lead in unverified} == {"COMMERCIAL_HVAC", "ELECTRICAL_UPGRADE", "PLUMBING"}
    # Same ids as the verified lead would have, but always ranked lower.
    assert {lead.lead_id for lead in unverified} == {lead.lead_id for lead in verified}
    assert max(lead.priority_score for lead in unverified) < min(lead.priority_score for lead in verified)
    assert all("unknown" in lead.estimated_scope_summary for lead in unverified)

def _with_status(filing: PermitFiling, status: str, source: PermitSourceSystem = PermitSourceSystem.CITY_OPEN_DATA) -> PermitFiling:
    return filing.model_copy(update={"status": status, "source": source})


def test_closed_building_permits_never_raise_leads():
    for status in ("Void", "Withdrawn", "Finaled"):
        building = _with_status(_filing("pb", "Commercial Building Permit", is_building_permit=True, days_ago=10), status)

        projects, leads = join_permits_into_projects([building], as_of=NOW)

        assert leads == [], status
        assert projects[0].signal_filing_id == "pb"


def test_lead_is_based_on_the_live_permit_not_a_newer_void_one():
    """9401 Hemphill: a voided $150K permit and a later live application at one address."""
    live = _with_status(
        _filing("live", "Commercial Building Permit", is_building_permit=True, days_ago=20, valuation_usd=328_125),
        "Incomplete Submittal",
    ).model_copy(update={"zip_code": "76134", "contractor_raw": "Live Builder LLC"})
    void = _with_status(
        _filing("void", "Commercial Building Permit", is_building_permit=True, days_ago=10, valuation_usd=150_000),
        "Void",
    ).model_copy(update={"contractor_raw": "Void Builder LLC"})
    registration = _tdlr("tabs", days_ago=5).model_copy(update={"zip_code": "76140", "contractor_raw": None})
    trade = _filing("pe", "Electrical", trade="ELECTRICAL_UPGRADE", days_ago=1).model_copy(
        update={"contractor_raw": "Example Electric LLC", "zip_code": "76134"}
    )

    projects, leads = join_permits_into_projects([live, void, registration, trade], as_of=NOW)

    project = projects[0]
    assert project.signal_filing_id == "live"
    assert project.building_permit_filed_date == live.filed_date
    assert project.latest_valuation_usd == 328_125
    assert project.zip_code == "76134"
    assert project.contractor_raw == "Live Builder LLC"
    assert {lead.trade for lead in leads} == {"COMMERCIAL_HVAC", "PLUMBING"}
    assert {lead.days_since_building_permit for lead in leads} == {20}


def test_cancelled_trade_permit_does_not_count_as_a_trade_on_file():
    building = _filing("pb", "Commercial Building Permit", is_building_permit=True, days_ago=10)
    void_trade = _with_status(_filing("pm", "Mechanical", trade="COMMERCIAL_HVAC", days_ago=5), "Void")
    finaled_trade = _with_status(_filing("pp", "Plumbing", trade="PLUMBING", days_ago=5), "Finaled")

    _, leads = join_permits_into_projects([building, void_trade, finaled_trade], as_of=NOW)

    assert {lead.trade for lead in leads} == {"COMMERCIAL_HVAC", "ELECTRICAL_UPGRADE"}


def test_completed_registration_raises_no_early_leads():
    from municipal_intel.adapters.connectors.tdlr_tabs import _STATUS_LABELS

    for status in (_STATUS_LABELS[3001], _STATUS_LABELS[3007]):
        finished = _tdlr("tabs", days_ago=5).model_copy(update={"status": status})

        projects, leads = join_permits_into_projects([finished], as_of=NOW)

        assert leads == [], status
        assert projects[0].signal_filing_id is None

    live = _tdlr("live", days_ago=20).model_copy(update={"status": "Project Registered"})
    closed = _tdlr("closed", days_ago=2).model_copy(update={"status": "Project Closed"})
    projects, leads = join_permits_into_projects([live, closed], as_of=NOW)
    assert projects[0].signal_filing_id == "live"
    assert leads and "registered with TDLR 20 days ago" in leads[0].estimated_scope_summary
