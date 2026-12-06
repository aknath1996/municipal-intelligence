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
from datetime import date, timedelta
from pathlib import Path
from uuid import UUID

import typer
import yaml
from dotenv import load_dotenv

from municipal_intel.adapters.connectors.dallas_opendata import DallasOpenDataConnector
from municipal_intel.adapters.connectors.tdlr_tabs import TdlrTabsConnector
from municipal_intel.adapters.geocoding.census import CensusGeocoder
from municipal_intel.domain.errors import MunicipalIntelError
from municipal_intel.domain.models import LeadStage, TradeVertical
from municipal_intel.engine.permit_joiner import join_permits_into_projects
from municipal_intel.persistence.db import BACKEND_ROOT, create_db_engine, create_session_factory
from municipal_intel.persistence.repository import MetroRepository

app = typer.Typer(help="Municipal Intelligence Engine CLI")

CONFIGS_DIR = Path(__file__).resolve().parents[2] / "configs" / "cities"

_CONNECTORS = {
    "dallas_opendata": DallasOpenDataConnector,
    "tdlr_tabs": TdlrTabsConnector,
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
    """Fetch metro sources and persist global data using the restricted ingestion role."""
    config = _load_metro_config(config_name)
    load_dotenv(BACKEND_ROOT / ".env")
    engine = create_db_engine(database_url, env_var="INGEST_DATABASE_URL")
    repo = MetroRepository(create_session_factory(engine))
    all_filings = []

    for source in config.get("permit_sources", []):
        connector_name = source["connector"]
        connector_cls = _CONNECTORS.get(connector_name)
        if connector_cls is None:
            typer.echo(f"  skip {source['id']}: connector '{connector_name}' not implemented yet")
            continue
        if source.get("status") == "NOT_VERIFIED":
            typer.echo(f"  skip {source['id']}: marked NOT_VERIFIED in config")
            continue

        since = date.today() - timedelta(days=source.get("lookback_days", 30))
        options = dict(source.get("options", {}))
        if connector_cls is TdlrTabsConnector:
            options["detail_cache"] = repo.tdlr_detail_cache()
        connector = connector_cls(page_size=source.get("page_size", 5000), **options)
        try:
            filings = connector.fetch_permits(
                since=since,
                zip_codes=source.get("zip_codes"),
                min_valuation_usd=source.get("min_valuation_usd"),
            )
        except MunicipalIntelError as exc:
            typer.echo(f"  {source['id']} failed: {exc}", err=True)
            raise typer.Exit(code=1) from exc
        finally:
            if hasattr(connector, "close"):
                connector.close()

        typer.echo(f"  {source['id']}: fetched {len(filings)} permit rows since {since}")
        if isinstance(connector, TdlrTabsConnector):
            typer.echo(f"    TDLR detail pages requested: {connector.detail_requests} (rest cached)")
        all_filings.extend(filings)

    detection = config.get("missing_permit_detection", {})
    projects, trade_leads = join_permits_into_projects(
        all_filings,
        min_days_since_building_permit=detection.get("min_days_since_building_permit", 5),
        max_days_since_building_permit=detection.get("max_days_since_building_permit", 180),
    )

    repo.save_join_results(projects, all_filings, trade_leads)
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
