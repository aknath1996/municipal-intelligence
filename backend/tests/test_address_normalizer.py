from municipal_intel.engine.address_normalizer import normalize_address


def test_strips_suite_and_unit_numbers():
    assert normalize_address("2900 Walnut Hill Ln Ste:100") == "2900 walnut hill ln"
    assert normalize_address("2900 Walnut Hill Ln Suite 100") == "2900 walnut hill ln"
    assert normalize_address("2900 Walnut Hill Ln Unit 100") == "2900 walnut hill ln"


def test_expands_street_suffix_to_canonical_short_form():
    assert normalize_address("2900 Walnut Hill Lane") == "2900 walnut hill ln"
    assert normalize_address("2900 Walnut Hill Ln") == "2900 walnut hill ln"


def test_expands_directionals_to_canonical_short_form():
    assert normalize_address("123 North Main Street") == normalize_address("123 N Main St")


def test_case_and_punctuation_insensitive():
    assert normalize_address("123 N. Main Street, Bldg B") == normalize_address("123 n main st")


def test_empty_input_returns_empty_key():
    assert normalize_address("") == ""
    assert normalize_address("   ") == ""


def test_different_addresses_produce_different_keys():
    assert normalize_address("100 Main St") != normalize_address("200 Main St")


def test_strips_retail_space_numbers_but_not_space_street_names():
    assert normalize_address("8687 N Central Expy Space 2256") == "8687 n central expy"
    assert normalize_address("8687 North Central Expressway") == "8687 n central expy"
    assert normalize_address("1601 Space Center Blvd") == "1601 space center blvd"


def test_collapses_an_exactly_repeated_address():
    assert normalize_address("4860 Mountain Creek Parkway 4860 Mountain Creek Parkway") == (
        "4860 mountain creek pkwy"
    )
