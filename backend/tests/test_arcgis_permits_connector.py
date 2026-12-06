from datetime import date, datetime, timedelta, timezone

import pytest

from municipal_intel.adapters.connectors.arcgis_permits import ArcGisPermitConnector
from municipal_intel.domain.errors import PortalError

TODAY_MS = int(datetime.combine(date.today(), datetime.min.time(), tzinfo=timezone.utc).timestamp() * 1000)

# Shapes copied from the live Fort Worth layer on 2026-12-05.
FW_BUILDING = {
    "Permit_No": "PB26-15334", "Permit_Type": "Commercial Building Permit", "Permit_SubType": "New",
    "Addr_No": 2157, "Direction": None, "Street_Name": "AVONDALE HASLET", "Street_Suffix": "RD",
    "Street_Suffix_Dir": None, "Zip_Code": 76052, "JobValue": "950000", "SqFt": None,
    "Use_Type": "Sales and Service", "Specific_Use": "Auto Repair", "Current_Status": "Issued",
    "Owner_Full_Name": "JANE PRIVATE", "File_Date": TODAY_MS,
}
FW_PLUMBING = {
    "Permit_No": "PP26-21800", "Permit_Type": "Plumbing", "Permit_SubType": "Standalone",
    "Addr_No": 2157, "Direction": None, "Street_Name": "AVONDALE HASLET", "Street_Suffix": "RD",
    "Street_Suffix_Dir": None, "Zip_Code": 76052, "JobValue": None, "Current_Status": "Issued",
    "File_Date": TODAY_MS,
}
# A trade permit at a house: no commercial building permit there.
FW_HOME_PLUMBING = dict(FW_PLUMBING, Permit_No="PP26-21804", Addr_No=3717, Direction="W", Street_Name="SPURGEON",
                        Street_Suffix="ST", Zip_Code=76133)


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

    def get(self, url, params=None, **_):
        self.calls.append((url, params))
        return _Response(self.pages.pop(0))

    def close(self):
        pass


def _connector(pages, page_size=1000):
    client = _Client(pages)
    connector = ArcGisPermitConnector(
        layer_url="https://example.arcgis.com/FeatureServer/0",
        dataset_page="https://data.fortworthtexas.gov/",
        city="Fort Worth",
        fields={
            "permit_number": "Permit_No", "permit_type": "Permit_Type", "filed_date": "File_Date",
            "address_parts": ["Addr_No", "Direction", "Street_Name", "Street_Suffix", "Street_Suffix_Dir"],
            "zip_code": "Zip_Code", "value": "JobValue", "area": "SqFt", "status": "Current_Status",
            "status_date": "Status_Date",
            "description_parts": ["Permit_SubType", "Use_Type", "Specific_Use"],
        },
        building_types=["Commercial Building Permit"],
        trade_types={"Mechanical": "COMMERCIAL_HVAC", "Plumbing": "PLUMBING"},
        exclude_address_patterns=["FOR REVIEW ONLY"],
        client=client,
        page_size=page_size,
    )
    return connector, client


def _page(*rows, more=False):
    return {"features": [{"attributes": r} for r in rows], "exceededTransferLimit": more}


def test_maps_fields_classifies_exact_types_and_never_reads_owner():
    connector, client = _connector([_page(FW_BUILDING, FW_PLUMBING, FW_HOME_PLUMBING)])

    building, plumbing = connector.fetch_permits(since=date.today() - timedelta(days=30), min_valuation_usd=100_000)

    assert (building.is_building_permit, building.trade) == (True, None)
    assert building.raw_street_address == "2157 AVONDALE HASLET RD"
    assert (building.city, building.state, building.zip_code) == ("Fort Worth", "TX", "76052")
    assert building.valuation_usd == 950_000
    assert building.work_description == "New · Sales and Service · Auto Repair"
    assert building.contractor_raw is None
    assert "JANE PRIVATE" not in building.model_dump_json()
    # The home's plumbing permit (no commercial building permit there) is not kept.
    assert (plumbing.external_permit_number, plumbing.trade) == ("PP26-21800", "PLUMBING")
    # Only configured types are requested, and only from the lookback date.
    where = client.calls[0][1]["where"]
    assert "'Commercial Building Permit'" in where and "'Mechanical'" in where and "DATE '" in where


def test_pages_until_transfer_limit_clears_and_keeps_newest_status():
    second = dict(FW_PLUMBING, Permit_No="PP26-2")
    finaled = dict(FW_PLUMBING, Current_Status="Finaled", Status_Date=2)
    issued = dict(FW_PLUMBING, Current_Status="Issued", Status_Date=1)
    connector, client = _connector(
        [_page(FW_BUILDING, more=True), _page(finaled, more=True), _page(issued, more=True), _page(second)],
        page_size=1,
    )

    filings = connector.fetch_permits(since=date.today() - timedelta(days=1))

    assert [(f.external_permit_number, f.status) for f in filings] == [
        ("PB26-15334", "Issued"), ("PP26-21800", "Finaled"), ("PP26-2", "Issued"),
    ]
    assert [call[1]["resultOffset"] for call in client.calls] == ["0", "1", "2", "3"]


def test_one_permit_covering_two_addresses_keeps_both_sites():
    second_site = dict(FW_BUILDING, Addr_No=2500, Street_Name="SYLVANIA CROSS", Street_Suffix="DR")
    connector, _ = _connector([_page(FW_BUILDING, second_site)])

    filings = connector.fetch_permits(since=date.today() - timedelta(days=1))

    assert sorted(f.raw_street_address for f in filings) == ["2157 AVONDALE HASLET RD", "2500 SYLVANIA CROSS DR"]
    assert len({f.filing_id for f in filings}) == 2


def test_skips_placeholders_and_small_jobs():
    placeholder = dict(FW_BUILDING, Permit_No="PB-X", Addr_No=26060059, Street_Name="FOR REVIEW ONLY")
    small = dict(FW_BUILDING, Permit_No="PB-S", JobValue="12760")
    connector, _ = _connector([_page(placeholder, small)])

    assert connector.fetch_permits(since=date.today() - timedelta(days=30), min_valuation_usd=100_000) == []


def test_arcgis_error_body_is_a_portal_error():
    connector, _ = _connector([{"error": {"code": 400, "message": "Invalid query"}}])

    with pytest.raises(PortalError):
        connector.fetch_permits(since=date.today())


def test_composite_permit_number_and_extra_filter_for_arlington_style_layers():
    row = {"FOLDERYEAR": "23", "FOLDERSEQUENCE": "101392", "FOLDERTYPE": "CP", "ISSUEDATE": TODAY_MS,
           "FOLDERNAME": "1900 SHERRY STREET", "ConstructionValuationDeclared": 3453328.0,
           "WORKDESC": "New Construction", "SUBDESC": "Educational", "MainUse": "School (ISD)"}
    client = _Client([_page(row)])
    connector = ArcGisPermitConnector(
        layer_url="https://example.arcgis.com/MapServer/1",
        dataset_page="https://opendata.arlingtontx.gov/",
        city="Arlington",
        fields={"permit_number": ["FOLDERYEAR", "FOLDERSEQUENCE"], "permit_type": "FOLDERTYPE",
                "filed_date": "ISSUEDATE", "address": "FOLDERNAME", "value": "ConstructionValuationDeclared",
                "description_parts": ["WORKDESC", "SUBDESC", "MainUse"]},
        building_types=["CP"],
        trade_types={},
        extra_where="WORKDESC IN ('New Construction')",
        client=client,
    )

    [filing] = connector.fetch_permits(since=date.today() - timedelta(days=30), min_valuation_usd=100_000)

    assert filing.external_permit_number == "23-101392"
    assert (filing.city, filing.zip_code, filing.is_building_permit) == ("Arlington", None, True)
    assert filing.work_description == "New Construction · Educational · School (ISD)"
    params = client.calls[0][1]
    assert params["where"].endswith("AND (WORKDESC IN ('New Construction'))")
    assert params["orderByFields"] == "FOLDERYEAR ASC"

def test_parcel_key_needs_every_part_and_recheck_finds_permits_by_number_outside_any_window():
    connector, client = _connector([])
    connector.fields["parcel_parts"] = ["B1_LEGAL_DESC", "B1_BLOCK", "B1_LOT"]
    old = TODAY_MS - 400 * 86_400_000
    full = dict(FW_BUILDING, File_Date=old, Current_Status="Void", B1_LEGAL_DESC="Oak Park", B1_BLOCK="1", B1_LOT="2")
    stored = connector._to_filing(dict(FW_BUILDING, File_Date=old))
    assert connector._to_filing(full).parcel_key == "OAK PARK|1|2"
    assert connector._to_filing(dict(full, B1_LOT=" ")).parcel_key is None

    client.pages = [_page(full, dict(full, Permit_No="PB26-99999"))]
    (rechecked,) = connector.recheck([stored])

    assert (rechecked.filing_id, rechecked.status) == (stored.filing_id, "Void")
    assert client.calls[0][1]["where"] == "(Permit_No = 'PB26-15334')"


def test_trade_permits_are_kept_at_suffix_variants_and_parcels_of_building_sites():
    building = dict(FW_BUILDING, B1_LEGAL_DESC="OAK PARK", B1_BLOCK="1", B1_LOT="2")
    no_suffix = dict(FW_PLUMBING, Permit_No="PP1", Street_Suffix=None)
    same_parcel = dict(FW_PLUMBING, Permit_No="PP2", Addr_No=2201, B1_LEGAL_DESC="OAK PARK", B1_BLOCK="1", B1_LOT="2")
    connector, _ = _connector([_page(building, no_suffix, same_parcel, FW_HOME_PLUMBING)])
    connector.fields["parcel_parts"] = ["B1_LEGAL_DESC", "B1_BLOCK", "B1_LOT"]

    kept = connector.fetch_permits(since=date.today() - timedelta(days=30))

    assert sorted(f.external_permit_number for f in kept) == ["PB26-15334", "PP1", "PP2"]
