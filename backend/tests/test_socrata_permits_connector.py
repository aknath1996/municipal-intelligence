from datetime import date, timedelta

from municipal_intel.adapters.connectors.socrata_permits import SocrataPermitConnector
from municipal_intel.domain.models import PermitSourceSystem

TODAY = date.today().isoformat() + "T00:00:00.000"
FUTURE = (date.today() + timedelta(days=20)).isoformat() + "T00:00:00.000"

# Shape copied from the live Collin CAD dataset (data.texas.gov 82ee-gbj5) on 2026-12-05.
COLLIN_ROW = {
    "permitid": "1274626", "permitnum": "26-03427", "permittypedescr": "Remodeling of Existing Structure",
    "permitissueddate": TODAY, "permitissuedby": "FRISCO CITY", "permitissuedto": "ELLIE MENTAL HEALTH",
    "permitvalue": "357000", "permitbldgarea": "2546", "permitbuildername": "STE 345",
    "propownername": "PRIVATE OWNER LLC", "proprescom": "Commercial",
    "situsconcatshort": "5757 WARREN PKWY", "situszip": "75034",
}


class _Response:
    status_code = 200

    def __init__(self, payload):
        self._payload = payload

    def raise_for_status(self):
        pass

    def json(self):
        return self._payload


class _Client:
    def __init__(self, pages):
        self.pages = list(pages)
        self.calls = []

    def get(self, url, params=None, headers=None):
        self.calls.append(params)
        return _Response(self.pages.pop(0))

    def close(self):
        pass


def _connector(pages, page_size=5000):
    client = _Client(pages)
    connector = SocrataPermitConnector(
        dataset_url="https://data.texas.gov/resource/82ee-gbj5.json",
        dataset_page="https://data.texas.gov/dataset/Collin-CAD-Building-Permits/82ee-gbj5",
        city_field="permitissuedby",
        city_map={"FRISCO CITY": "Frisco", "PLANO CITY": "Plano"},
        extra_where="proprescom='Commercial'",
        source_system="APPRAISAL_DISTRICT",
        fields={
            "permit_number": "permitnum", "permit_type": "permittypedescr", "filed_date": "permitissueddate",
            "address": "situsconcatshort", "zip_code": "situszip", "value": "permitvalue",
            "area": "permitbldgarea", "project_name": "permitissuedto",
        },
        building_types=["Remodeling of Existing Structure", "Finish Out"],
        min_area_sqft_when_value_missing=2500,
        app_token="",
        client=client,
        page_size=page_size,
    )
    return connector, client


def test_maps_city_and_fields_without_owner_or_builder():
    connector, client = _connector([[COLLIN_ROW]])

    [filing] = connector.fetch_permits(since=date.today() - timedelta(days=30), min_valuation_usd=100_000)

    assert (filing.city, filing.state, filing.zip_code) == ("Frisco", "TX", "75034")
    assert filing.source == PermitSourceSystem.APPRAISAL_DISTRICT
    assert (filing.is_building_permit, filing.trade) == (True, None)
    assert filing.project_name == "ELLIE MENTAL HEALTH"
    assert (filing.valuation_usd, filing.area_sqft) == (357_000, 2546)
    assert filing.contractor_raw is None
    dumped = filing.model_dump_json()
    assert "PRIVATE OWNER" not in dumped and "STE 345" not in dumped
    where = client.calls[0]["$where"]
    assert "permitissuedby IN ('FRISCO CITY', 'PLANO CITY')" in where and "(proprescom='Commercial')" in where


def test_skips_unlisted_cities_future_dates_and_unsized_jobs_and_dedupes():
    dallas = dict(COLLIN_ROW, permitissuedby="DALLAS CITY")
    future = dict(COLLIN_ROW, permitnum="26-9", permitissueddate=FUTURE)
    unsized = dict(COLLIN_ROW, permitnum="26-8", permitvalue="0", permitbldgarea="0")
    duplicate = dict(COLLIN_ROW, permitid="999")
    connector, _ = _connector([[COLLIN_ROW, dallas, future, unsized, duplicate]])

    filings = connector.fetch_permits(since=date.today() - timedelta(days=30), min_valuation_usd=100_000)

    assert [f.external_permit_number for f in filings] == ["26-03427"]


def test_pages_until_a_short_page():
    second = dict(COLLIN_ROW, permitnum="26-2", situsconcatshort="1 MAIN ST")
    connector, client = _connector([[COLLIN_ROW], [second], []], page_size=1)

    filings = connector.fetch_permits(since=date.today() - timedelta(days=1))

    assert len(filings) == 2
    assert [c["$offset"] for c in client.calls] == ["0", "1", "2"]
