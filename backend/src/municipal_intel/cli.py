"""
Typer CLI for the municipal intelligence engine.

Phase 1 priority command is `run-metro`, wiring the Dallas Metro permit
pipeline end to end: PermitDataSource connector(s) -> engine.permit_joiner
-> MetroRepository. The original Legistar/PDF-extraction flow
(`run-city`/`extract-local`/`replay`/`digest` from docs/PHASE_1_CHECKLIST.md)
remains a documented future adapter and is intentionally not implemented
here yet — see docs/METRO_PIVOT.md.
"""

import json
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from uuid import UUID

import typer
import yaml
from dotenv import load_dotenv

from municipal_intel.adapters.connectors.arcgis_permits import ArcGisPermitConnector
from municipal_intel.adapters.connectors.dallas_opendata import DallasOpenDataConnector
from municipal_intel.adapters.connectors.socrata_permits import SocrataPermitConnector
from municipal_intel.adapters.connectors.tdlr_tabs import TdlrTabsConnector
from municipal_intel.adapters.geocoding.census import CensusGeocoder
from municipal_intel.domain.errors import MunicipalIntelError
from municipal_intel.domain.models import LeadStage, PermitSourceSystem, TradeVertical
from municipal_intel.engine.permit_joiner import join_permits_into_projects
from municipal_intel.engine.permit_status import is_recognized
from municipal_intel.persistence.db import BACKEND_ROOT, create_db_engine, create_session_factory
from municipal_intel.persistence.repository import MetroRepository

app = typer.Typer(help="Municipal Intelligence Engine CLI")

CONFIGS_DIR = Path(__file__).resolve().parents[2] / "configs" / "cities"

_CONNECTORS = {
    "dallas_opendata": DallasOpenDataConnector,
    "tdlr_tabs": TdlrTabsConnector,
    "arcgis_permits": ArcGisPermitConnector,
    "socrata_permits": SocrataPermitConnector,
}

# Connectors that can look stored records up again by permit number.
_RECHECK_SOURCES = {
    DallasOpenDataConnector: PermitSourceSystem.DALLAS_OPENDATA,
    ArcGisPermitConnector: PermitSourceSystem.CITY_OPEN_DATA,
    TdlrTabsConnector: PermitSourceSystem.TDLR_TABS,
}


def _load_metro_config(config_name: str) -> dict:
    config_path = CONFIGS_DIR / f"{config_name}.yaml"
    if not config_path.exists():
        raise typer.BadParameter(f"No config found at {config_path}")
    with config_path.open() as f:
        return yaml.safe_load(f)


@app.command("run-metro")
def run_metro(
    config_name: str = typer.Argument(..., help="Config file stem under configs/cities/, e.g. tx_dallas_metro"),
    database_url: str | None = typer.Option(None, help="Overrides INGEST_DATABASE_URL env var"),
) -> None:
    """Fetch metro sources and persist global data using the restricted ingestion role.

    Each source declares the city it covers. If any source for a city fails,
    that whole city is left out of this run, so its existing leads stay as they
    were instead of being judged on half the data. Other cities still update.
    """
    config = _load_metro_config(config_name)
    load_dotenv(BACKEND_ROOT / ".env")
    engine = create_db_engine(database_url, env_var="INGEST_DATABASE_URL")
    repo = MetroRepository(create_session_factory(engine))
    fetched: list = []
    rechecked: list = []
    failed_cities: set[str] = set()
    attempted_cities: set[str] = set()
    no_trade_permit_cities: set[str] = set()

    # Every address is judged on its full stored history, not just this run's window.
    config_cities = {
        city.split(",")[0].strip()
        for source in config.get("permit_sources", [])
        for city in (source.get("jurisdictions") or [source["jurisdiction"]])
    }
    stored = repo.stored_filings(config_cities)
    tracked = repo.tracked_project_ids()
    # Records a saved/in-progress lead could be based on; rechecked by number if this run's window misses them.
    tracked_candidates = [
        f for project_id, f in stored
        if project_id in tracked and (f.is_building_permit or f.source == PermitSourceSystem.TDLR_TABS)
    ]

    for source in config.get("permit_sources", []):
        connector_name = source["connector"]
        connector_cls = _CONNECTORS.get(connector_name)
        if connector_cls is None:
            typer.echo(f"  skip {source['id']}: connector '{connector_name}' not implemented yet")
            continue
        if source.get("status") == "NOT_VERIFIED":
            typer.echo(f"  skip {source['id']}: marked NOT_VERIFIED in config")
            continue

        cities = source.get("jurisdictions") or [source["jurisdiction"]]
        attempted_cities.update(cities)
        if source.get("trade_permits") is False:
            no_trade_permit_cities.update(cities)
        since = date.today() - timedelta(days=source.get("lookback_days", 30))
        options = dict(source.get("options", {}))
        if connector_cls is TdlrTabsConnector:
            options["detail_cache"] = repo.tdlr_detail_cache()
        connector = None
        try:
            connector = connector_cls(page_size=source.get("page_size", 5000), **options)
            filings = connector.fetch_permits(
                since=since,
                zip_codes=source.get("zip_codes"),
                min_valuation_usd=source.get("min_valuation_usd"),
            )
        except MunicipalIntelError as exc:
            typer.echo(f"  {source['id']} FAILED ({', '.join(cities)} skipped this run): {exc}", err=True)
            failed_cities.update(cities)
            continue
        finally:
            if connector is not None and hasattr(connector, "close"):
                connector.close()

        typer.echo(f"  {source['id']}: fetched {len(filings)} permit rows since {since}")
        if isinstance(connector, TdlrTabsConnector):
            typer.echo(f"    TDLR detail pages requested: {connector.detail_requests} (rest cached)")
        fetched.extend(filings)

        system = _RECHECK_SOURCES.get(connector_cls)
        fetched_ids = {f.filing_id for f in filings}
        due = [
            f for f in tracked_candidates
            if system is not None and f.source == system and f"{f.city}, {f.state}" in cities
            and f.filing_id not in fetched_ids
        ]
        if due:
            recheck_connector = connector_cls(page_size=source.get("page_size", 5000), **options)
            try:
                found = recheck_connector.recheck(due)
                rechecked.extend(found)
                typer.echo(f"    rechecked {len(found)} of {len(due)} saved/in-progress records outside the window")
            except MunicipalIntelError as exc:
                # Their leads keep the last known record, marked unconfirmed.
                typer.echo(f"  warning: {source['id']} recheck failed: {exc}", err=True)
            finally:
                if hasattr(recheck_connector, "close"):
                    recheck_connector.close()

    good_cities = attempted_cities - failed_cities
    in_good = lambda f: f"{f.city}, {f.state}" in good_cities  # noqa: E731
    fetched = [f for f in fetched if in_good(f)]
    rechecked = [f for f in rechecked if in_good(f)]
    if not good_cities:
        typer.echo("No city fetched successfully; nothing saved.", err=True)
        raise typer.Exit(code=1)

    lead_eligible_ids = {f.filing_id for f in fetched}
    rechecked = [f for f in rechecked if f.filing_id not in lead_eligible_ids]
    confirmed_ids = lead_eligible_ids | {f.filing_id for f in rechecked}
    all_filings = fetched + rechecked + [f for _, f in stored if in_good(f) and f.filing_id not in confirmed_ids]

    unrecognized = Counter(
        (f.source.value, f.city, f.status) for f in fetched + rechecked if not is_recognized(f.status)
    )
    if unrecognized:
        listed = "; ".join(f"{src} {city}: '{status}' x{n}" for (src, city, status), n in unrecognized.most_common())
        typer.echo(
            f"WARNING: unrecognized source statuses (their leads are 'Verify first'; "
            f"classify them in engine/permit_status.py): {listed}",
            err=True,
        )

    detection = config.get("missing_permit_detection", {})
    projects, trade_leads = join_permits_into_projects(
        all_filings,
        min_days_since_building_permit=detection.get("min_days_since_building_permit", 5),
        max_days_since_building_permit=detection.get("max_days_since_building_permit", 180),
        cities_without_trade_permits=no_trade_permit_cities,
        confirmed_ids=confirmed_ids,
        lead_eligible_ids=lead_eligible_ids,
    )
    # Filings carry the city the record states; keep only cities this run was responsible for.
    dropped_projects = projects
    projects = [p for p in projects if p.jurisdiction in good_cities]
    kept = {p.project_id for p in projects}
    trade_leads = [lead for lead in trade_leads if lead.project_id in kept]
    dropped_filings = {
        fid for p in dropped_projects if p.project_id not in kept for fid in p.filing_ids
    }
    all_filings = [f for f in all_filings if f.filing_id not in dropped_filings]

    repo.save_join_results(projects, all_filings, trade_leads)
    repo.upsert_coverage(
        [
            {
                "jurisdiction": city,
                "display_name": city.split(",")[0].strip(),
                "metro": config["metro"],
                "verifies_trade_permits": city not in no_trade_permit_cities,
            }
            for city in sorted(good_cities)
        ],
        ingested_at=datetime.now(timezone.utc),
    )
    timing = repo.recompute_trade_timing()
    typer.echo(f"  bid-window timing stored for {len(timing)} city/trade pair(s)")
    assigned = repo.assign_leads_to_tenants()

    pending = repo.projects_needing_geocode()
    if pending:
        geocoder = CensusGeocoder()
        try:
            matched = repo.save_geocodes(geocoder.geocode(pending))
            typer.echo(f"  geocoded {matched} of {len(pending)} new job addresses for the map")
        except MunicipalIntelError as exc:
            # Leads are already saved; only map pins are missing until the next run.
            typer.echo(f"  warning: geocoding skipped: {exc}", err=True)
        finally:
            geocoder.close()

    early = sum(1 for lead in trade_leads if lead.lead_stage == LeadStage.EARLY_TDLR_REGISTRATION)
    typer.echo(
        f"Done: {len(all_filings)} filings -> {len(projects)} projects -> "
        f"{len(trade_leads)} active trade leads ({early} early-stage TDLR); "
        f"assigned to {len(assigned)} tenant subscription(s)"
    )
    if failed_cities:
        typer.echo(f"PARTIAL: not updated this run: {', '.join(sorted(failed_cities))}", err=True)
        raise typer.Exit(code=2)


def _split_csv(value: str | None) -> list[str] | None:
    items = [item.strip() for item in (value or "").split(",") if item.strip()]
    return items or None


@app.command("upsert-tenant")
def upsert_tenant(
    name: str = typer.Option(..., help="Tenant (customer) name; used as the idempotency key"),
    user_id: str = typer.Option(..., help="Login identity from the auth provider, e.g. an email"),
    trades: str = typer.Option(
        "COMMERCIAL_HVAC,ELECTRICAL_UPGRADE,PLUMBING", help="Comma-separated TradeVertical values"
    ),
    zip_codes: str | None = typer.Option(None, help="Comma-separated ZIP codes; omit for all"),
    min_priority: int = typer.Option(0, help="Only assign leads at or above this priority (0-100)"),
    database_url: str | None = typer.Option(None, help="Overrides INGEST_DATABASE_URL env var"),
) -> None:
    """Create/update a tenant, its member, and subscription; then assign matching leads."""
    trade_list = _split_csv(trades) or []
    valid = {trade.value for trade in TradeVertical}
    unknown = sorted(set(trade_list) - valid)
    if unknown:
        raise typer.BadParameter(f"Unknown trades: {', '.join(unknown)}")

    engine = create_db_engine(database_url, env_var="INGEST_DATABASE_URL")
    repo = MetroRepository(create_session_factory(engine))
    tenant_id = repo.upsert_tenant(
        name, user_id, trade_list, zip_codes=_split_csv(zip_codes), min_priority=min_priority
    )
    assigned = repo.assign_leads_to_tenants()
    typer.echo(f"Tenant {name} ({tenant_id}): {assigned.get(tenant_id, 0)} active leads assigned")


@app.command("tenant-leads")
def tenant_leads(
    tenant_id: str = typer.Option(..., help="Tenant UUID"),
    user_id: str = typer.Option(..., help="Authenticated user identity; must be a tenant member"),
    limit: int = typer.Option(10, help="Max rows to print"),
    database_url: str | None = typer.Option(None, help="Overrides DATABASE_URL env var"),
) -> None:
    """Read a tenant's leads through the customer-facing, RLS-restricted app role."""
    engine = create_db_engine(database_url, env_var="DATABASE_URL")
    repo = MetroRepository(create_session_factory(engine))
    rows = repo.query_active_leads_for_tenant(UUID(tenant_id), user_id)
    typer.echo(f"{len(rows)} active leads visible to {user_id}")
    for row in rows[:limit]:
        typer.echo(
            json.dumps(
                {
                    "lead_id": row.lead_id,
                    "trade": row.trade,
                    "lead_stage": row.lead_stage,
                    "priority_score": row.priority_score,
                    "summary": row.estimated_scope_summary,
                }
            )
        )


@app.command("leads")
def leads(
    trade: str | None = typer.Option(None, help="Filter to one TradeVertical, e.g. COMMERCIAL_HVAC"),
    min_priority: int = typer.Option(0, help="Minimum priority_score (1-100)"),
    limit: int = typer.Option(20, help="Max rows to print"),
    database_url: str | None = typer.Option(None, help="Overrides INGEST_DATABASE_URL env var"),
) -> None:
    """Print global active candidate leads for trusted internal operations."""
    engine = create_db_engine(database_url, env_var="INGEST_DATABASE_URL")
    repo = MetroRepository(create_session_factory(engine))
    rows = repo.query_active_leads(trade=trade, min_priority=min_priority)[:limit]

    for row in rows:
        typer.echo(
            json.dumps(
                {
                    "lead_id": row.lead_id,
                    "trade": row.trade,
                    "lead_stage": row.lead_stage,
                    "priority_score": row.priority_score,
                    "summary": row.estimated_scope_summary,
                }
            )
        )


if __name__ == "__main__":
    app()
