from datetime import date, datetime

import pytest

from municipal_intel.adapters.connectors.tdlr_tabs import TdlrTabsConnector, parse_project_detail
from municipal_intel.domain.errors import PortalError
from municipal_intel.domain.models import PermitFiling, PermitSourceSystem

# Trimmed from https://www.tdlr.texas.gov/TABS/Search/Project/TABS2027007377 (2026-12-05).
DETAIL_HTML = """
<dl class="dl-horizontal">
    <dt>Project Name:</dt>
    <dd>gorjana NorthPark</dd>
    <dt>Location Address:</dt>
    <dd>8687 N Central Expy Space 2256</dd>
    <dd>Dallas, TX 75225</dd>
    <dt>Location County:</dt>
    <dd>Dallas</dd>
</dl>
<dl class="dl-horizontal">
    <dt>Estimated Cost:</dt>
    <dd>$599,729</dd>
    <dt>Scope of Work:</dt>
    <dd>961 sqft, new storefront including glazing &amp; doors</dd>
    <dt>Square Footage:</dt>
        <dd>961 ft <sup>2</sup></dd>
</dl>
<div class="project-details-contact"><dt>Contact Name:</dt><dd>Someone</dd></div>
"""


def _search_row(number: str, cost: float, created: datetime | None = None) -> dict:
    created = created or datetime.combine(date.today(), datetime.min.time())
    return {
        "ProjectNumber": number,
        "ProjectName": f"Project {number}",
        "ProjectStatus": 3008,
        "ProjectCreatedOn": created.isoformat(),
        "City": 415,
        "TypeOfWork": 9002,
        "EstimatedCost": cost,
    }


class _Response:
    def __init__(self, payload=None, text=""):
        self._payload = payload
        self.text = text

    def raise_for_status(self):
        pass

    def json(self):
        return self._payload


class _FakeClient:
    def __init__(self, rows, details):
        self.rows = rows
        self.details = details
        self.posts = []
        self.gets = []

    def post(self, url, data=None):
        self.posts.append(data)
        start, length = int(data["start"]), int(data["length"])
        page = self.rows[start : start + length]
        return _Response({"recordsFiltered": len(self.rows), "data": page})

    def get(self, url):
        self.gets.append(url)
        return _Response(text=self.details[url.rsplit("/", 1)[1]])


def test_parse_project_detail_extracts_project_facts_without_personal_contacts():
    detail = parse_project_detail(DETAIL_HTML)

    assert detail == {
        "street": "8687 N Central Expy Space 2256",
        "city": "Dallas",
        "state": "TX",
        "zip_code": "75225",
        "scope": "961 sqft, new storefront including glazing & doors",
        "area_sqft": 961.0,
        "tdlr_parties": {},
        "tdlr_schedule": {},
        "status": None,
    }


@pytest.mark.parametrize("completion,expected", [
    ("5/31/2029", {"start_date": "2026-12-01", "completion_date": "2029-05-31"}),
    ("2/30/2029", {"start_date": "2026-12-01"}),
])
def test_planned_dates_keep_valid_calendar_dates_without_using_filing_date(completion, expected):
    page = DETAIL_HTML + f"<dl><dt>Start Date:</dt><dd>12/1/2026</dd><dt>Completion Date:</dt><dd>{completion}</dd></dl>"
    client = _FakeClient([_search_row("TABS1", 500000)], {"TABS1": page})
    assert TdlrTabsConnector(client=client).fetch_permits(date.today())[0].tdlr_schedule == expected


@pytest.mark.parametrize("owner,expected", [
    ("Example Health Resources", {"owner": "Example Health Resources", "design_firm": "Example Design, Inc."}),
    ("Jane Example", {"design_firm": "Example Design, Inc."}),
])
def test_tdlr_filing_extracts_only_organization_names(owner, expected):
    html = DETAIL_HTML + f"""
    <dl><dt>Owner Name:</dt><dd>{owner}</dd>
    <dt>Owner Phone:</dt><dd>555-0100</dd><dt>Contact Name:</dt><dd>Jane Example</dd></dl>
    <dl><dt>Design Firm Name:</dt><dd>Example Design, Inc.</dd>
    <dt>Design Firm Phone:</dt><dd>555-0101</dd></dl>
    """
    client = _FakeClient([_search_row("TABS1", 500000)], {"TABS1": html})
    filings = TdlrTabsConnector(client=client).fetch_permits(date.today())
    assert filings[0].tdlr_parties == expected
    assert filings[0].contractor_raw is None


def test_fetch_permits_maps_registrations_and_skips_low_value_and_placeholder_addresses():
    placeholder = DETAIL_HTML.replace("8687 N Central Expy Space 2256", "Various Locations")
    client = _FakeClient(
        rows=[_search_row("TABS1", 599_729), _search_row("TABS2", 50_000), _search_row("TABS3", 300_000)],
        details={"TABS1": DETAIL_HTML, "TABS3": placeholder},
    )
    connector = TdlrTabsConnector(client=client, page_size=2)

    filings = connector.fetch_permits(since=date.today(), min_valuation_usd=100_000)

    assert [int(post["start"]) for post in client.posts] == [0, 2]
    assert all(post["LocationCity"] == "415" for post in client.posts)
    assert sorted(url.rsplit("/", 1)[1] for url in client.gets) == ["TABS1", "TABS3"]
    assert len(filings) == 1
    filing = filings[0]
    assert filing.filing_id == "TDLR_TABS:TABS1"
    assert filing.is_building_permit is False and filing.trade is None
    assert filing.normalized_address_key == "8687 n central expy"
    assert filing.zip_code == "75225"
    assert filing.valuation_usd == 599_729
    assert filing.permit_type_raw == "TDLR TABS Registration - Renovation/Alteration"
    assert filing.status == "Project Registered"


def test_cached_registrations_skip_the_detail_page_request():
    cached = {**parse_project_detail(DETAIL_HTML), "description": "Project TABS1; cached scope"}
    del cached["scope"]
    client = _FakeClient(rows=[_search_row("TABS1", 599_729)], details={})
    connector = TdlrTabsConnector(client=client, detail_cache={"TABS1": cached})

    filings = connector.fetch_permits(since=date.today(), min_valuation_usd=100_000)

    assert client.gets == [] and connector.detail_requests == 0
    assert filings[0].work_description == "cached scope"
    assert filings[0].project_name == "Project TABS1"
    assert filings[0].zip_code == "75225"


def test_fetch_permits_rejects_unexpected_search_shape():
    class _BadClient(_FakeClient):
        def post(self, url, data=None):
            return _Response({"error": "nope"})

    with pytest.raises(PortalError):
        TdlrTabsConnector(client=_BadClient([], {})).fetch_permits(since=date.today())


def test_unmapped_status_codes_stay_visible_and_recheck_reads_the_current_status():
    from municipal_intel.adapters.connectors.tdlr_tabs import _status_label

    assert _status_label(3007) == "Project Closed"
    assert _status_label(3099) == "TDLR status code 3099"
    assert _status_label(None) is None

    page = DETAIL_HTML + "<dl><dt>Current Status:</dt><dd>Project Closed</dd></dl>"
    client = _FakeClient([], {"TABS1": page, "TABS2": DETAIL_HTML})
    connector = TdlrTabsConnector(client=client)
    filing = PermitFiling(
        filing_id="TDLR_TABS:TABS1", source=PermitSourceSystem.TDLR_TABS, external_permit_number="TABS1",
        permit_type_raw="TDLR TABS Registration - New Construction", status="Project Registered",
        raw_street_address="1 Main St", normalized_address_key="1 main st", city="Dallas",
        source_url="https://www.tdlr.texas.gov/TABS/Search/Project/TABS1",
    )
    no_status = filing.model_copy(update={"filing_id": "TDLR_TABS:TABS2", "external_permit_number": "TABS2"})

    rechecked = connector.recheck([filing, no_status])

    assert [(f.filing_id, f.status) for f in rechecked] == [("TDLR_TABS:TABS1", "Project Closed")]
