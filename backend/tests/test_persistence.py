from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from municipal_intel.domain.models import PermitFiling, PermitSourceSystem
from municipal_intel.engine.address_normalizer import normalize_address
from municipal_intel.engine.permit_joiner import join_permits_into_projects
from municipal_intel.persistence.db import (
    _use_psycopg_driver,
    create_db_engine,
    create_session_factory,
)
from municipal_intel.persistence.repository import MetroRepository
from municipal_intel.persistence.tables import Base


def _filing(filing_id: str, trade: str | None = None) -> PermitFiling:
    now = datetime.now(timezone.utc)
    address = "2900 Walnut Hill Ln"
    return PermitFiling(
        filing_id=filing_id,
        source=PermitSourceSystem.DALLAS_OPENDATA,
        external_permit_number=filing_id,
        permit_type_raw="Building (BU) Commercial  Finish Out" if trade is None else "Commercial Mechanical Permit",
        trade=trade,
        is_building_permit=trade is None,
        filed_date=now - timedelta(days=10 if trade is None else 8),
        raw_street_address=address,
        normalized_address_key=normalize_address(address),
        city="Dallas",
        valuation_usd=250_000,
        source_url="https://www.dallasopendata.com/Services/Building-Permits/e7gq-4sah",
    )


def test_postgres_urls_use_psycopg_driver_and_sqlite_urls_remain_unchanged():
    assert _use_psycopg_driver("postgresql://user:pass@host/db?sslmode=require") == (
        "postgresql+psycopg://user:pass@host/db?sslmode=require"
    )
    assert _use_psycopg_driver("sqlite:///:memory:") == "sqlite:///:memory:"


def test_postgres_engine_requires_ssl_but_sqlite_remains_available():
    with pytest.raises(RuntimeError, match="sslmode"):
        create_db_engine("postgresql://user:pass@localhost/db")

    engine = create_db_engine(
        "postgresql://user:pass@localhost/db?sslmode=require"
    )
    engine.dispose()

    sqlite_engine = create_db_engine("sqlite:///:memory:")
    sqlite_engine.dispose()


def test_repository_persists_leads_and_deactivates_resolved_trade_leads():
    engine = create_db_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    repository = MetroRepository(create_session_factory(engine))
    now = datetime.now(timezone.utc)

    building = _filing("building")
    projects, leads = join_permits_into_projects([building], as_of=now)
    repository.save_join_results(projects, [building], leads)
    assert len(repository.query_active_leads(trade="COMMERCIAL_HVAC")) == 1

    mechanical = _filing("mechanical", trade="COMMERCIAL_HVAC")
    filings = [building, mechanical]
    projects, leads = join_permits_into_projects(filings, as_of=now)
    repository.save_join_results(projects, filings, leads)

    assert repository.query_active_leads(trade="COMMERCIAL_HVAC") == []
    assert len(repository.query_active_leads(trade="ELECTRICAL_UPGRADE")) == 1
    engine.dispose()


def test_tdlr_cache_refreshes_old_rows_but_reuses_checked_organization_data():
    engine = create_db_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    repository = MetroRepository(create_session_factory(engine))
    registration = _filing("registration").model_copy(update={
        "source": PermitSourceSystem.TDLR_TABS,
        "is_building_permit": False,
    })
    projects, leads = join_permits_into_projects([registration])
    repository.save_join_results(projects, [registration], leads)
    assert "registration" not in repository.tdlr_detail_cache()

    for parties in ({"owner": "Example Health Resources"}, {}):
        updated = registration.model_copy(update={"tdlr_parties": parties, "tdlr_schedule": {}})
        repository.save_join_results(projects, [updated], leads)
        assert repository.tdlr_detail_cache()["registration"]["tdlr_parties"] == parties
        assert repository.tdlr_detail_cache()["registration"]["tdlr_schedule"] == {}
    engine.dispose()


def test_subscriptions_assign_matching_leads_and_unlink_ones_that_stop_matching():
    engine = create_db_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    repository = MetroRepository(create_session_factory(engine))
    building = _filing("building").model_copy(update={"zip_code": "75220"})
    projects, leads = join_permits_into_projects([building])
    repository.save_join_results(projects, [building], leads)

    hvac_tenant = repository.upsert_tenant("HVAC Co", "a@example.com", ["COMMERCIAL_HVAC"])
    other_zip = repository.upsert_tenant(
        "Elsewhere", "b@example.com", ["PLUMBING"], zip_codes=["75201"]
    )
    assert repository.assign_leads_to_tenants() == {hvac_tenant: 1, other_zip: 0}

    # Re-running upsert is idempotent by name and updates the subscription.
    assert repository.upsert_tenant(
        "HVAC Co", "a@example.com", ["PLUMBING", "ELECTRICAL_UPGRADE"]
    ) == hvac_tenant
    assert repository.assign_leads_to_tenants()[hvac_tenant] == 2

    with engine.connect() as connection:
        linked = connection.execute(
            text("SELECT lead_id FROM tenant_trade_leads WHERE tenant_id = :t"),
            {"t": hvac_tenant.hex},
        ).scalars().all()
    assert sorted(lead_id.rsplit(":", 1)[1] for lead_id in linked) == [
        "ELECTRICAL_UPGRADE", "PLUMBING",
    ]
    engine.dispose()


def test_signal_record_is_saved_and_cancelled_permits_are_left_out_of_timing():
    engine = create_db_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    repository = MetroRepository(create_session_factory(engine))
    now = datetime.now(timezone.utc)
    building = _filing("building").model_copy(update={"filed_date": now - timedelta(days=40)})
    voided = _filing("voided-hvac", trade="COMMERCIAL_HVAC").model_copy(
        update={"filed_date": now - timedelta(days=38), "status": " VOID "}
    )
    issued = _filing("issued-hvac", trade="COMMERCIAL_HVAC").model_copy(
        update={"filed_date": now - timedelta(days=10), "status": "Issued"}
    )
    filings = [building, voided, issued]
    projects, leads = join_permits_into_projects(filings, as_of=now)
    repository.save_join_results(projects, filings, leads)

    timing = repository.recompute_trade_timing(min_samples=1)

    assert timing[("Dallas, TX", "COMMERCIAL_HVAC")] == (30.0, 30.0, 1)
    with engine.connect() as connection:
        assert connection.execute(text("SELECT signal_filing_id FROM projects")).scalar_one() == "building"
    engine.dispose()
