"""Focused tests for Tyler EnerGov CSS JSON hydrator (McKinney / Collin County)."""

from municipal_intel.adapters.hydrators.energov import pick_energov_companies


def test_pick_energov_companies_prefers_gc_and_skips_personal_names():
    contacts = [
        {"ContactTypeName": "Responsible Master Plumber", "GlobalEntityName": "L & J Services"},
        {"ContactTypeName": "General Contractor", "GlobalEntityName": "Horizon Retail Construction, Inc."},
        {"ContactTypeName": "Applicant", "GlobalEntityName": "", "FirstName": "Katelyn", "LastName": "Adams"},
        {"ContactTypeName": "Architect", "GlobalEntityName": "Rouch Architects"},
    ]
    gc, role, app = pick_energov_companies(contacts)
    assert gc == "Horizon Retail Construction, Inc."
    assert role == "General Contractor"
    assert app == "Rouch Architects"
