from datetime import date, timedelta

import pytest

from municipal_intel.adapters.connectors.dallas_opendata import (
    DallasOpenDataConnector,
    _month_windows,
    business_name_only,
    classify_permit_type,
)
from municipal_intel.domain.errors import PortalError

# Real record fetched from https://www.dallasopendata.com/resource/e7gq-4sah.json
# on 2026-12-05 (see docs/METRO_PIVOT.md), with issued_date set relative to
# today so the fixture stays valid regardless of when the suite runs.
REAL_SAMPLE_ROW = {
    "permit_number": "2011231026",
    "permit_type": "Building (BU) Commercial  Finish Out",
    "issued_date": date.today().strftime("%m/%d/%y"),
    "mapsco": "23-P",
    "contractor": "VERITAS GENERAL CONTRACTORS LLC 5402 HARBOR TOWN DR, DALLAS, TX 75287 (469) 393-1300",
    "value": "300000",
    "area": "12000",
    "work_description": "INTERIOR REMODEL ONLY",
    "land_use": "GEN MERCHANDISE OR FOOD STORE > 3500 SQ. FT.",
    "street_address": "2900 WALNUT HILL LN Ste:100",
    "zip_code": "75220",
}


class _FakeResponse:
    status_code = 200

    def __init__(self, payload):
        self._payload = payload

    def raise_for_status(self):
        pass

    def json(self):
        return self._payload


class _FakeClient:
    def __init__(self, payload):
        self._payload = payload
        self.last_params = None
        self.calls = []

    def get(self, url, params=None, headers=None):
        self.last_params = params
        self.calls.append(params)
        return _FakeResponse(self._payload)

    def close(self):
        pass


class _RaisingClient:
    def get(self, url, params=None, headers=None):
        import httpx

        raise httpx.ConnectError("boom")

    def close(self):
        pass


class _PagingClient:
    def __init__(self, rows):
        self._rows = rows
        self.calls = []

    def get(self, url, params=None, headers=None):
        self.calls.append(params)
        offset = int(params["$offset"])
        limit = int(params["$limit"])
        return _FakeResponse(self._rows[offset : offset + limit])

    def close(self):
        pass


@pytest.mark.parametrize(
    "permit_type_raw,expected_trade,expected_is_building",
    [
        ("Building (BU) Commercial  Finish Out", None, True),
        ("Commercial New Construction Permit", None, True),
        ("Commercial Mechanical Permit", "COMMERCIAL_HVAC", False),
        ("Commercial Electrical Permit", "ELECTRICAL_UPGRADE", False),
        ("Electrical (EW) Commercial  Renovation", "ELECTRICAL_UPGRADE", False),
        ("Commercial Plumbing Permit", "PLUMBING", False),
        ("Mechanical (ME) Commercial  Alteration", "COMMERCIAL_HVAC", False),
        ("Mechanical (ME) Commercial  Renovation", "COMMERCIAL_HVAC", False),
        ("Plumbing (PL) Commercial  Alteration", "PLUMBING", False),
        ("Plumbing (PL) Commercial  Renovation", "PLUMBING", False),
        ("Commercial Roofing Permit", "ROOFING", False),
        ("Some Unknown Permit Type", None, False),
    ],
)
def test_classify_permit_type_exact_verified_strings(permit_type_raw, expected_trade, expected_is_building):
    trade, is_building_permit = classify_permit_type(permit_type_raw)
    assert trade == expected_trade
    assert is_building_permit == expected_is_building


def test_fetch_permits_maps_real_sample_row_to_permit_filing():
    client = _FakeClient([REAL_SAMPLE_ROW])
    connector = DallasOpenDataConnector(client=client)

    filings = connector.fetch_permits(since=date.today())

    assert len(filings) == 1
    filing = filings[0]
    assert filing.filing_id == "DALLAS_OPENDATA:2011231026"
    assert filing.is_building_permit is True
    assert filing.trade is None
    assert filing.normalized_address_key == "2900 walnut hill ln"
    assert filing.valuation_usd == 300000.0
    assert filing.zip_code == "75220"


def test_fetch_permits_filters_out_rows_older_than_since():
    old_row = {**REAL_SAMPLE_ROW, "issued_date": "01/01/18"}
    client = _FakeClient([old_row])
    connector = DallasOpenDataConnector(client=client)

    filings = connector.fetch_permits(since=date.today())

    assert filings == []


def test_fetch_permits_applies_zip_and_valuation_filters():
    client = _FakeClient([REAL_SAMPLE_ROW])
    connector = DallasOpenDataConnector(client=client)

    assert connector.fetch_permits(since=date.today(), zip_codes=["75201"]) == []
    assert connector.fetch_permits(since=date.today(), min_valuation_usd=1_000_000) == []
    assert len(connector.fetch_permits(since=date.today(), zip_codes=["75220"], min_valuation_usd=100_000)) == 1


def test_min_valuation_keeps_low_value_trade_filings_for_matching():
    trade_row = {
        **REAL_SAMPLE_ROW,
        "permit_number": "trade-1",
        "permit_type": "Commercial Mechanical Permit",
        "value": "5000",
    }
    connector = DallasOpenDataConnector(client=_FakeClient([REAL_SAMPLE_ROW, trade_row]))

    filings = connector.fetch_permits(since=date.today(), min_valuation_usd=100_000)

    assert [filing.external_permit_number for filing in filings] == ["2011231026", "trade-1"]


def test_fetch_permits_wraps_network_errors_as_portal_error():
    connector = DallasOpenDataConnector(client=_RaisingClient())

    with pytest.raises(PortalError):
        connector.fetch_permits(since=date.today())


def test_rejected_app_token_names_the_setting_to_fix():
    class _ForbiddenClient(_FakeClient):
        def get(self, url, params=None, headers=None):
            response = _FakeResponse([])
            response.status_code = 403
            return response

    connector = DallasOpenDataConnector(client=_ForbiddenClient([]), app_token="wrong")

    with pytest.raises(PortalError, match="SOCRATA_APP_TOKEN"):
        connector.fetch_permits(since=date.today())


def test_query_uses_year_and_month_windows_not_text_sorting():
    client = _FakeClient([REAL_SAMPLE_ROW])
    connector = DallasOpenDataConnector(client=client)

    connector.fetch_permits(since=date.today())

    where = client.last_params["$where"]
    assert f"issued_date like '%/{date.today():%y}'" in where
    assert f"issued_date >= '{date.today():%m/%d/%y}'" in where
    assert f"issued_date <= '{date.today():%m/%d/%y}'" in where
    assert client.last_params["$order"] == "permit_number ASC"


def test_month_windows_split_at_month_and_year_boundaries():
    windows = _month_windows(date(2026, 12, 29), date(2027, 1, 3))

    assert windows == [
        (date(2026, 12, 29), date(2026, 12, 31)),
        (date(2027, 1, 1), date(2027, 1, 3)),
    ]


def test_fetch_permits_paginates_until_short_page():
    rows = [
        {**REAL_SAMPLE_ROW, "permit_number": f"permit-{n}"}
        for n in range(3)
    ]
    client = _PagingClient(rows)
    connector = DallasOpenDataConnector(client=client, page_size=2)

    filings = connector.fetch_permits(since=date.today())

    assert len(filings) == 3
    assert [int(call["$offset"]) for call in client.calls] == [0, 2]


def test_fetch_permits_does_not_query_future_dates():
    client = _FakeClient([REAL_SAMPLE_ROW])
    connector = DallasOpenDataConnector(client=client)

    assert connector.fetch_permits(since=date.today() + timedelta(days=1)) == []
    assert client.calls == []

def test_building_permit_without_value_uses_area_threshold():
    big = {**REAL_SAMPLE_ROW, "permit_number": "big", "value": None, "area": "12000"}
    small = {**REAL_SAMPLE_ROW, "permit_number": "small", "value": None, "area": "800"}
    with_area_rule = DallasOpenDataConnector(
        client=_FakeClient([big, small]), min_area_sqft_when_value_missing=2500
    )
    without_area_rule = DallasOpenDataConnector(client=_FakeClient([big, small]))

    kept = with_area_rule.fetch_permits(since=date.today(), min_valuation_usd=100_000)

    assert [f.external_permit_number for f in kept] == ["big"]
    assert kept[0].valuation_usd is None and kept[0].area_sqft == 12000
    assert without_area_rule.fetch_permits(since=date.today(), min_valuation_usd=100_000) == []


def test_city_suffix_is_stripped_from_street_address():
    row = {**REAL_SAMPLE_ROW, "street_address": "125 N ADAMS AVE, Dallas, TX"}
    connector = DallasOpenDataConnector(client=_FakeClient([row]))

    filing = connector.fetch_permits(since=date.today())[0]

    assert filing.raw_street_address == "125 N ADAMS AVE"
    assert filing.normalized_address_key == "125 n adams ave"


@pytest.mark.parametrize(
    "raw,expected",
    [
        (REAL_SAMPLE_ROW["contractor"], "VERITAS GENERAL CONTRACTORS LLC"),
        ("HCBeck, LTD", "HCBeck, LTD"),
        ("3D BUILDERS INC 100 MAIN ST, DALLAS, TX", "3D BUILDERS INC"),
        ("ACME PLUMBING (214) 555-0100", "ACME PLUMBING"),
        ("   ", None),
        (None, None),
    ],
)
def test_contractor_keeps_business_name_only(raw, expected):
    assert business_name_only(raw) == expected


def test_fetched_filing_has_no_contractor_phone_or_address():
    filing = DallasOpenDataConnector(client=_FakeClient([REAL_SAMPLE_ROW])).fetch_permits(since=date.today())[0]
    assert filing.contractor_raw == "VERITAS GENERAL CONTRACTORS LLC"


@pytest.mark.parametrize(
    "description,expected",
    [
        ("DO NOT ISSUE THIS PERMIT - SEE DANIEL - QTEAM MEETING 12.03.26 (ALL DAY)- New office", "Hold note in city record"),
        ("***DO NOT PROCESS PERMIT GO SEE DANIEL *** Q-TEAM - New townhomes", "Hold note in city record"),
        ("RSVP- ELIGIBLE - WE DO NOT PROCESS COMPLETE WORK STARTED PERMITS", None),
        ("QTEAM INHOUSE - Interior finish out", None),
    ],
)
def test_city_hold_notes_become_a_status_dallas_otherwise_lacks(description, expected):
    row = {**REAL_SAMPLE_ROW, "work_description": description}

    filing = DallasOpenDataConnector(client=_FakeClient([row])).fetch_permits(since=date.today())[0]

    assert filing.status == expected
    assert filing.work_description == description


def test_recheck_looks_permits_up_by_number_without_date_or_size_filters():
    old = {**REAL_SAMPLE_ROW, "issued_date": "01/15/24", "work_description": "DO NOT ISSUE - SEE DANIEL - office"}
    client = _FakeClient([old])
    connector = DallasOpenDataConnector(client=client)
    stored = connector._to_filing({**old, "work_description": "office"})

    (rechecked,) = connector.recheck([stored])

    assert rechecked.filing_id == stored.filing_id
    assert rechecked.status == "Hold note in city record"
    assert f"permit_number in ('{stored.external_permit_number}')" == client.calls[0]["$where"]
