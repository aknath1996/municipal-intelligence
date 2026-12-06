from datetime import date, datetime, timedelta, timezone

from sqlalchemy import text
from typer.testing import CliRunner

from municipal_intel import cli
from municipal_intel.domain.models import PermitFiling, PermitSourceSystem
from municipal_intel.engine.address_normalizer import normalize_address
from municipal_intel.engine.permit_joiner import join_permits_into_projects
from municipal_intel.persistence.db import create_db_engine, create_session_factory
from municipal_intel.persistence.repository import MetroRepository
from municipal_intel.persistence.tables import Base

NOW = datetime.now(timezone.utc)
ADDRESS = "2157 Avondale Haslet Rd"


def _filing(number: str, days_ago: int, *, trade: str | None = None, status: str = "Issued") -> PermitFiling:
    return PermitFiling(
        filing_id=f"CITY_OPEN_DATA:Fort Worth:{number}:{normalize_address(ADDRESS)}",
        source=PermitSourceSystem.CITY_OPEN_DATA,
        external_permit_number=number,
        permit_type_raw="Plumbing" if trade else "Commercial Building Permit",
        trade=trade,
        is_building_permit=trade is None,
        status=status,
        filed_date=NOW - timedelta(days=days_ago),
        raw_street_address=ADDRESS,
        normalized_address_key=normalize_address(ADDRESS),
        city="Fort Worth",
        zip_code="76052",
        valuation_usd=950_000,
        source_url="https://data.fortworthtexas.gov/",
    )


class _FakeConnector:
    """Window fetch returns only a new trade permit; the saved lead's old permit is found by number as Void."""

    rechecked_numbers: list[str] = []

    def __init__(self, **_):
        pass

    def fetch_permits(self, since: date, zip_codes=None, min_valuation_usd=None):
        return [_filing("PP-NEW", 2, trade="PLUMBING")]

    def recheck(self, filings):
        _FakeConnector.rechecked_numbers = [f.external_permit_number for f in filings]
        return [f.model_copy(update={"status": "Void"}) for f in filings]

    def close(self):
        pass


def test_saved_lead_outside_the_window_keeps_its_history_and_gets_its_status_rechecked(tmp_path, monkeypatch):
    url = f"sqlite:///{tmp_path / 'metro.db'}"
    engine = create_db_engine(url)
    Base.metadata.create_all(engine)
    repo = MetroRepository(create_session_factory(engine))

    # An earlier run stored the building permit and its lead; a company saved the job.
    old_permit = _filing("PB-OLD", 200)
    projects, leads = join_permits_into_projects([old_permit], as_of=NOW - timedelta(days=60))
    repo.save_join_results(projects, [old_permit], leads)
    project_id = projects[0].project_id
    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE tenant_project_status (tenant_id TEXT, project_id TEXT, status TEXT)"))
        connection.execute(text("INSERT INTO tenant_project_status VALUES ('t1', :p, 'SAVED')"), {"p": project_id})

    monkeypatch.setattr(cli, "_load_metro_config", lambda _: {
        "metro": "DFW",
        "permit_sources": [{"id": "fake_fw", "connector": "fake", "jurisdiction": "Fort Worth, TX", "lookback_days": 180}],
    })
    monkeypatch.setitem(cli._CONNECTORS, "fake", _FakeConnector)
    monkeypatch.setitem(cli._SOURCE_SYSTEMS, _FakeConnector, PermitSourceSystem.CITY_OPEN_DATA)

    result = CliRunner().invoke(cli.app, ["run-metro", "anything", "--database-url", url])

    assert result.exit_code == 0, result.output
    assert _FakeConnector.rechecked_numbers == ["PB-OLD"]
    with engine.connect() as connection:
        project = connection.execute(
            text("SELECT signal_filing_id, signal_check, building_permit_filed_date, latest_valuation_usd FROM projects WHERE project_id = :p"),
            {"p": project_id},
        ).one()
        filings = connection.execute(
            text("SELECT external_permit_number, status FROM permits_and_filings WHERE project_id = :p ORDER BY 1"),
            {"p": project_id},
        ).all()
    # The project wasn't rebuilt from the new trade permit alone, and shows the source's current status.
    assert (project.signal_filing_id, project.signal_check, project.latest_valuation_usd) == (old_permit.filing_id, "CLOSED", 950_000)
    assert project.building_permit_filed_date is not None
    assert [tuple(row) for row in filings] == [("PB-OLD", "Void"), ("PP-NEW", "Issued")]


class _FailingConnector:
    """A source that is down (TDLR returned 503 on 2026-12-06)."""

    def __init__(self, **_):
        pass

    def fetch_permits(self, **_):
        from municipal_intel.domain.errors import PortalError

        raise PortalError("Server error '503 Service Unavailable'")

    def close(self):
        pass


def _setup(tmp_path, monkeypatch, connector_cls):
    url = f"sqlite:///{tmp_path / 'metro.db'}"
    engine = create_db_engine(url)
    Base.metadata.create_all(engine)
    monkeypatch.setattr(cli, "_load_metro_config", lambda _: {
        "metro": "DFW",
        "permit_sources": [{"id": "fake_fw", "connector": "fake", "jurisdiction": "Fort Worth, TX", "lookback_days": 180}],
    })
    monkeypatch.setitem(cli._CONNECTORS, "fake", connector_cls)
    monkeypatch.setitem(cli._SOURCE_SYSTEMS, connector_cls, PermitSourceSystem.CITY_OPEN_DATA)
    return url, engine


class _RecentPermitConnector(_FakeConnector):
    def fetch_permits(self, **_):
        return [_filing("PB-NEW", 20)]


def _active_leads(engine) -> int:
    with engine.connect() as connection:
        return connection.execute(text("SELECT count(*) FROM trade_leads WHERE is_active")).scalar_one()


def test_verified_denial_survives_source_refresh_and_stops_the_lead(tmp_path, monkeypatch):
    url, engine = _setup(tmp_path, monkeypatch, _RecentPermitConnector)
    runner = CliRunner()
    assert runner.invoke(cli.app, ["run-metro", "x", "--database-url", url]).exit_code == 0
    assert _active_leads(engine) == 3

    city_record = "https://example.com/official-permit"
    with engine.begin() as connection:
        connection.execute(text("""
            UPDATE permits_and_filings
               SET verified_closed_status = 'Closed - Denied', verified_closed_source_url = :url,
                   verified_closed_at = CURRENT_TIMESTAMP
             WHERE external_permit_number = 'PB-NEW'
        """), {"url": city_record})

    result = runner.invoke(cli.app, ["run-metro", "x", "--database-url", url])
    assert result.exit_code == 0, result.output
    assert _active_leads(engine) == 0
    with engine.connect() as connection:
        assert connection.execute(text("SELECT status FROM permits_and_filings")).scalar_one() == "Issued"
        assert connection.execute(text("SELECT signal_check FROM projects")).scalar_one() == "CLOSED"
    [(_, filing, _)] = MetroRepository(create_session_factory(engine)).stored_filings({"Fort Worth"})
    assert (filing.status, filing.source_url) == ("Closed - Denied", city_record)


def test_a_failed_source_keeps_its_data_and_the_build_still_runs(tmp_path, monkeypatch):
    url, engine = _setup(tmp_path, monkeypatch, _RecentPermitConnector)
    runner = CliRunner()
    assert runner.invoke(cli.app, ["run-metro", "x", "--database-url", url]).exit_code == 0
    assert _active_leads(engine) == 3

    # The source goes down: fetch reports it, the build still runs on the stored data.
    monkeypatch.setitem(cli._CONNECTORS, "fake", _FailingConnector)
    monkeypatch.setitem(cli._SOURCE_SYSTEMS, _FailingConnector, PermitSourceSystem.CITY_OPEN_DATA)
    result = runner.invoke(cli.app, ["run-metro", "x", "--database-url", url])

    assert result.exit_code == 2, result.output
    assert "Built:" in result.output and "kept their previous data: fake_fw" in result.output
    assert _active_leads(engine) == 3
    with engine.connect() as connection:
        status = connection.execute(text("SELECT last_success_at IS NOT NULL, last_error FROM source_fetch_status")).one()
    assert status[0] and "503" in status[1]


def test_build_needs_no_source_and_only_the_latest_fetch_raises_leads(tmp_path, monkeypatch):
    url, engine = _setup(tmp_path, monkeypatch, _RecentPermitConnector)
    runner = CliRunner()
    assert runner.invoke(cli.app, ["fetch-metro", "x", "--database-url", url]).exit_code == 0
    assert _active_leads(engine) == 0  # fetching alone builds nothing

    # build-leads never touches a connector.
    monkeypatch.setitem(cli._CONNECTORS, "fake", _FailingConnector)
    assert runner.invoke(cli.app, ["build-leads", "x", "--database-url", url]).exit_code == 0
    assert _active_leads(engine) == 3

    # The source stops returning the permit: it can no longer raise leads.
    class _EmptyConnector(_FakeConnector):
        def fetch_permits(self, **_):
            return []

    monkeypatch.setitem(cli._CONNECTORS, "fake", _EmptyConnector)
    monkeypatch.setitem(cli._SOURCE_SYSTEMS, _EmptyConnector, PermitSourceSystem.CITY_OPEN_DATA)
    assert runner.invoke(cli.app, ["run-metro", "x", "--database-url", url]).exit_code == 0
    assert _active_leads(engine) == 0
    with engine.connect() as connection:
        assert connection.execute(text("SELECT signal_check FROM projects")).scalar_one() == "UNCONFIRMED"
