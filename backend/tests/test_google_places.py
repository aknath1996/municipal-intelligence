"""Focused tests for Google Places business-name matching guardrails."""

from municipal_intel.adapters.hydrators.google_places import is_confident_business_match


def test_confident_business_match_requires_texas_and_matching_core():
    assert is_confident_business_match(
        "COMMERCE CONSTRUCTION CO LP",
        "Commerce Construction Co., L.P.",
        "131 E Exchange Ave #220, Fort Worth, TX 76164, USA",
    )
    assert is_confident_business_match(
        "THE BECK GROUP",
        "Beck Group",
        "1601 Elm St, Dallas, TX 75201, USA",
    )
    # Reject out-of-state matches.
    assert not is_confident_business_match(
        "COMMERCE CONSTRUCTION CO LP",
        "Commerce Construction Co., L.P.",
        "100 Main St, Los Angeles, CA 90012, USA",
    )
    # Reject unrelated company names.
    assert not is_confident_business_match(
        "RENOVO CONSTRUCTION, LLC",
        "Renovo Dental Spa",
        "500 Main St, Dallas, TX 75201, USA",
    )
