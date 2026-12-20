from datetime import date, timedelta

from municipal_intel.adapters.connectors.ckan_permits import CkanPermitConnector
from municipal_intel.domain.models import PermitSourceSystem

TODAY = date.today().isoformat()
FUTURE = (date.today() + timedelta(days=20)).isoformat()

HEADER = "PERMIT TYPE,PERMIT #,PROJECT NAME,WORK TYPE,ADDRESS,DATE ISSUED,DECLARED VALUATION,AREA (SF)"


def _row(permit_type, number, address, issued, value="", area="", work="New", name="Acme"):
    # ADDRESS is quoted because it contains commas, exactly like the live CSV.
    return f'{permit_type},{number},{name},{work},"{address}",{issued},{value},{area}'


def _csv(*rows):
    return "\r\n".join([HEADER, *rows]) + "\r\n"


class _Response:
    status_code = 200

    def __init__(self, text):
        self.text = text

    def raise_for_status(self):
        pass


class _Client:
    def __init__(self, text):
        self.text = text
        self.calls = []

    def get(self, url, params=None, headers=None):
        self.calls.append(url)
        return _Response(self.text)

    def close(self):
        pass


def _connector(csv_text):
    client = _Client(csv_text)
    connector = CkanPermitConnector(
        dataset_url="https://data.sanantonio.gov/dataset/x/resource/y/download/permits_issued.csv",
        dataset_page="https://data.sanantonio.gov/dataset/building-permits",
        city="San Antonio",
        fields={
            "permit_number": "PERMIT #",
            "permit_type": "PERMIT TYPE",
            "filed_date": "DATE ISSUED",
            "address": "ADDRESS",
            "value": "DECLARED VALUATION",
            "area": "AREA (SF)",
            "description_parts": ["WORK TYPE", "PROJECT NAME"],
        },
        building_types=["Comm New Building Permit"],
        trade_types={
            "Mechanical Permit": "COMMERCIAL_HVAC",
            "Electrical General Permit": "ELECTRICAL_UPGRADE",
            "Plumbing General Permit": "PLUMBING",
        },
        min_area_sqft_when_value_missing=2500,
        client=client,
    )
    return connector, client


def test_parses_address_zip_and_keeps_trade_permit_at_building_site():
    addr = "8751 STATE HWY 151, City of San Antonio, TX 78245"
    connector, _ = _connector(_csv(
        _row("Comm New Building Permit", "COM-BLG-PMT24-40200788", addr, TODAY, value="3500000.0", area="9110.0"),
        _row("Mechanical Permit", "COM-BLG-PMT24-40200788", addr, TODAY),
    ))

    filings = connector.fetch_permits(since=date.today() - timedelta(days=30), min_valuation_usd=100_000)

    building = next(f for f in filings if f.is_building_permit)
    trade = next(f for f in filings if f.trade)
    assert (building.city, building.state, building.zip_code) == ("San Antonio", "TX", "78245")
    assert building.raw_street_address == "8751 STATE HWY 151"
    assert (building.valuation_usd, building.area_sqft) == (3_500_000, 9110)
    assert building.source == PermitSourceSystem.CITY_OPEN_DATA
    assert trade.trade == "COMMERCIAL_HVAC"
    # Same source permit number, but the type keeps the two filing ids distinct.
    assert building.external_permit_number == trade.external_permit_number
    assert building.filing_id != trade.filing_id


def test_drops_trade_permit_with_no_building_permit_at_its_site():
    connector, _ = _connector(_csv(
        _row("Comm New Building Permit", "B-1", "100 MAIN ST, City of San Antonio, TX 78205", TODAY, value="500000"),
        _row("Plumbing General Permit", "P-9", "999 ELSEWHERE AVE, City of San Antonio, TX 78210", TODAY),
    ))

    filings = connector.fetch_permits(since=date.today() - timedelta(days=30), min_valuation_usd=100_000)

    assert [f.permit_type_raw for f in filings] == ["Comm New Building Permit"]


def test_skips_residential_types_future_dates_and_undersized_buildings():
    addr = "1 OAK, City of San Antonio, TX 78201"
    connector, _ = _connector(_csv(
        _row("Comm New Building Permit", "B-ok", addr, TODAY, value="500000"),
        _row("Res New Building Permit", "R-1", addr, TODAY, value="500000"),      # unlisted type
        _row("Comm New Building Permit", "B-future", addr, FUTURE, value="500000"),
        _row("Comm New Building Permit", "B-small", addr, TODAY, value="0", area="100"),  # no value, too small
    ))

    filings = connector.fetch_permits(since=date.today() - timedelta(days=30), min_valuation_usd=100_000)

    assert [f.external_permit_number for f in filings] == ["B-ok"]


def test_does_not_leak_contact_name_and_requests_the_feed_once():
    addr = "5 ELM, City of San Antonio, TX 78209"
    connector, client = _connector(_csv(
        _row("Comm New Building Permit", "B-1", addr, TODAY, value="500000", name="Jane Homeowner"),
    ))

    filings = connector.fetch_permits(since=date.today() - timedelta(days=30), min_valuation_usd=100_000)

    assert len(client.calls) == 1
    assert filings[0].contractor_raw is None
