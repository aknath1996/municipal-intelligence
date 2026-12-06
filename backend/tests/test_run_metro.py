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
    monkeypatch.setitem(cli._RECHECK_SOURCES, _FakeConnector, PermitSourceSystem.CITY_OPEN_DATA)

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
