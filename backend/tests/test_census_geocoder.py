from municipal_intel.adapters.geocoding.census import (
    AddressInput,
    CensusGeocoder,
    parse_batch_response,
)

# Recorded from a live Census batch response on 2026-12-05.
LIVE_RESPONSE = (
    '"0","8687 N Central Expy, Dallas, TX, 75225","Match","Exact","8687 N CENTRAL EXPY, DALLAS, TX, 75225",'
    '"-96.770781543651,32.869462381456","103240853","L"\n'
    '"1","Various Locations, Dallas, TX, ","No_Match"\n'
)


def test_parse_batch_response_maps_matches_and_misses():
    results = parse_batch_response(LIVE_RESPONSE, {"0": "project-a", "1": "project-b"})

    assert results["project-a"] == (32.869462381456, -96.770781543651)
    assert results["project-b"] is None


class _Response:
    def __init__(self, text):
        self.text = text

    def raise_for_status(self):
        pass


class _FakeClient:
    def __init__(self):
        self.bodies = []

    def post(self, url, data=None, files=None):
        self.bodies.append(files["addressFile"][1].decode())
        return _Response(LIVE_RESPONSE)


def test_geocode_sends_sanitized_csv_rows():
    client = _FakeClient()
    geocoder = CensusGeocoder(client=client)

    results = geocoder.geocode([
        AddressInput("project-a", "8687 n central expy", "Dallas", "TX", "75225"),
        AddressInput("project-b", "various, locations", "Dallas", "TX", None),
    ])

    assert client.bodies == ["0,8687 n central expy,Dallas,TX,75225\n1,various  locations,Dallas,TX,"]
    assert results == {"project-a": (32.869462381456, -96.770781543651), "project-b": None}
