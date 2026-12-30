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
import time
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from uuid import UUID

import typer
import yaml
from dotenv import load_dotenv

from municipal_intel.adapters.connectors.arcgis_permits import ArcGisPermitConnector
from municipal_intel.adapters.connectors.ckan_permits import CkanPermitConnector
from municipal_intel.adapters.connectors.dallas_opendata import DallasOpenDataConnector
from municipal_intel.adapters.connectors.socrata_permits import SocrataPermitConnector
from municipal_intel.adapters.connectors.tdlr_tabs import TdlrTabsConnector
from municipal_intel.adapters.geocoding.census import CensusGeocoder
from municipal_intel.adapters.hydrators.accela import ACCELA_AGENCIES, AccelaHydrator
from municipal_intel.adapters.hydrators.bid_desk import (
    lookup_apollo_estimator,
    lookup_hunter_estimator,
    lookup_website_bid_desk,
)
from municipal_intel.adapters.hydrators.dallas_reports import (
    fetch_dallas_active_report_xlsx,
    parse_dallas_report_xlsx,
)
from municipal_intel.adapters.hydrators.energov import ENERGOV_AGENCIES, EnerGovHydrator
from municipal_intel.adapters.hydrators.etrakit import ETRAKIT_AGENCIES, ETrakitHydrator
from municipal_intel.adapters.hydrators.fort_worth_reports import (
    FORT_WORTH_AGENCIES,
    FortWorthReportHydrator,
    fetch_fort_worth_building_report_rows,
    parse_fort_worth_building_report_pdf,
)
from municipal_intel.adapters.hydrators.google_places import lookup_google_place_business
from municipal_intel.adapters.hydrators.tdlr_licenses import lookup_tdlr_business
from municipal_intel.adapters.notifications.daily_digest import (
    DEFAULT_FROM,
    DigestLead,
    HotAlertLead,
    NudgeLead,
    RadarLead,
    clean_digest_title,
    render_digest_email,
    render_follow_up_nudge_email,
    render_hot_alert_email,
    render_monday_radar_email,
    render_trial_ended_email,
    send_via_resend,
    unsubscribe_url_for,
)
from municipal_intel.domain.errors import MunicipalIntelError
from municipal_intel.domain.models import LeadStage, PermitSourceSystem, TradeVertical
from municipal_intel.engine.data_audit import format_audit_markdown, run_metro_audit
from municipal_intel.engine.permit_joiner import join_permits_into_projects
from municipal_intel.engine.permit_status import is_recognized
from municipal_intel.persistence.db import BACKEND_ROOT, create_db_engine, create_session_factory
from municipal_intel.persistence.repository import SOURCE_STATE_IN_WINDOW, SOURCE_STATE_RECHECKED, MetroRepository

app = typer.Typer(help="Municipal Intelligence Engine CLI")

CONFIGS_DIR = Path(__file__).resolve().parents[2] / "configs" / "cities"

_CONNECTORS = {
    "dallas_opendata": DallasOpenDataConnector,
    "tdlr_tabs": TdlrTabsConnector,
    "arcgis_permits": ArcGisPermitConnector,
    "socrata_permits": SocrataPermitConnector,
    "ckan_permits": CkanPermitConnector,
}

# The record source each connector writes (Socrata layers declare theirs in config).
_SOURCE_SYSTEMS = {
    DallasOpenDataConnector: PermitSourceSystem.DALLAS_OPENDATA,
    ArcGisPermitConnector: PermitSourceSystem.CITY_OPEN_DATA,
    TdlrTabsConnector: PermitSourceSystem.TDLR_TABS,
    CkanPermitConnector: PermitSourceSystem.CITY_OPEN_DATA,
}


def _load_metro_config(config_name: str) -> dict:
    config_path = CONFIGS_DIR / f"{config_name}.yaml"
    if not config_path.exists():
        raise typer.BadParameter(f"No config found at {config_path}")
    with config_path.open() as f:
        return yaml.safe_load(f)


def _source_cities(source: dict) -> list[str]:
    return source.get("jurisdictions") or [source["jurisdiction"]]


def _source_system(connector_cls: type, source: dict) -> PermitSourceSystem:
    """The PermitSourceSystem a configured source writes (one per source)."""
    if connector_cls is SocrataPermitConnector:
        return PermitSourceSystem(source.get("options", {}).get("source_system", PermitSourceSystem.CITY_OPEN_DATA.value))
    return _SOURCE_SYSTEMS[connector_cls]


def _active_sources(config: dict) -> list[tuple[dict, type]]:
    sources = []
    for source in config.get("permit_sources", []):
        connector_cls = _CONNECTORS.get(source["connector"])
        if connector_cls is None:
            typer.echo(f"  skip {source['id']}: connector '{source['connector']}' not implemented yet")
        elif source.get("status") == "NOT_VERIFIED":
            typer.echo(f"  skip {source['id']}: marked NOT_VERIFIED in config")
        else:
            sources.append((source, connector_cls))
    return sources


def _config_cities(config: dict) -> set[str]:
    return {city for source, _ in _active_sources(config) for city in _source_cities(source)}


def _repo(database_url: str | None) -> MetroRepository:
    load_dotenv(BACKEND_ROOT / ".env")
    engine = create_db_engine(database_url, env_var="INGEST_DATABASE_URL")
    return MetroRepository(create_session_factory(engine))


def _fetch(config: dict, repo: MetroRepository) -> set[str]:
    """
    Fetch stage: pull each source and store what it returned. Sources are
    independent: one failing leaves its last successful data (and its state
    marks) untouched and never stops the others. Returns failed source ids.
    """
    names = {city.split(",")[0].strip() for city in _config_cities(config)}
    stored = repo.stored_filings(names)
    tracked = repo.tracked_project_ids()
    # Records a saved/in-progress lead could be based on; rechecked by number if the window misses them.
    tracked_candidates = [
        f for project_id, f, _ in stored
        if project_id in tracked and (f.is_building_permit or f.source == PermitSourceSystem.TDLR_TABS)
    ]
    failed: set[str] = set()
    succeeded_cities: dict[str, bool] = {}

    for source, connector_cls in _active_sources(config):
        cities = _source_cities(source)
        city_names = {city.split(",")[0].strip() for city in cities}
        system = _source_system(connector_cls, source)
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
            # Records stating a city this source isn't responsible for are left out.
            filings = [f for f in filings if f.city in city_names]
            fetched_ids = {f.filing_id for f in filings}
            due = [
                f for f in tracked_candidates
                if f.source == system and f.city in city_names and f.filing_id not in fetched_ids
            ]
            rechecked = []
            if due and hasattr(connector, "recheck"):
                try:
                    rechecked = connector.recheck(due)
                    typer.echo(f"    rechecked {len(rechecked)} of {len(due)} saved/in-progress records outside the window")
                except MunicipalIntelError as exc:
                    # Their leads keep the last known record, marked unconfirmed.
                    typer.echo(f"  warning: {source['id']} recheck failed: {exc}", err=True)
        except MunicipalIntelError as exc:
            typer.echo(f"  {source['id']} FAILED (its last successful data is kept): {exc}", err=True)
            repo.record_source_fetch(source["id"], ok=False, error=str(exc))
            failed.add(source["id"])
            for city in cities:
                succeeded_cities[city] = False
            continue
        finally:
            if connector is not None and hasattr(connector, "close"):
                connector.close()

        repo.save_source_fetch(system, city_names, filings, rechecked)
        repo.record_source_fetch(source["id"], ok=True, rows=len(filings))
        for city in cities:
            succeeded_cities.setdefault(city, True)
        typer.echo(f"  {source['id']}: fetched {len(filings)} permit rows since {since}")
        if isinstance(connector, TdlrTabsConnector):
            typer.echo(f"    TDLR detail pages requested: {connector.detail_requests} (rest cached)")

    # A city is "updated" when every one of its sources succeeded in this fetch.
    fresh = sorted(city for city, ok in succeeded_cities.items() if ok)
    if fresh:
        repo.upsert_coverage(_coverage_rows(config, fresh), ingested_at=datetime.now(timezone.utc))
    return failed


def _coverage_rows(config: dict, cities: list[str]) -> list[dict]:
    no_trade = {c for source, _ in _active_sources(config) if source.get("trade_permits") is False for c in _source_cities(source)}
    return [
        {
            "jurisdiction": city,
            "display_name": city.split(",")[0].strip(),
            "metro": config["metro"],
            "verifies_trade_permits": city not in no_trade,
        }
        for city in cities
    ]


STALE_SOURCE_HOURS = 36


def _build(config: dict, repo: MetroRepository) -> None:
    """
    Build stage: projects, leads, scores, timing and tenant assignment from
    stored data only (no source requests; geocoding is best-effort). A
    record raises leads only if its source returned it in that source's
    latest successful window fetch (IN_WINDOW); rechecked records confirm
    status but don't raise leads.
    """
    cities = sorted(_config_cities(config))
    names = {city.split(",")[0].strip() for city in cities}
    stored = [(pid, f, state) for pid, f, state in repo.stored_filings(names) if f"{f.city}, {f.state}" in cities]
    filings = [f for _, f, _ in stored]
    lead_eligible_ids = {f.filing_id for _, f, state in stored if state == SOURCE_STATE_IN_WINDOW}
    confirmed_ids = lead_eligible_ids | {f.filing_id for _, f, state in stored if state == SOURCE_STATE_RECHECKED}

    status = repo.source_fetch_status()
    now = datetime.now(timezone.utc)
    stale = []
    for source, _ in _active_sources(config):
        last_success = status.get(source["id"], (None, None, None))[1]
        if last_success is not None and now - last_success > timedelta(hours=STALE_SOURCE_HOURS):
            stale.append(f"{source['id']} (last success {last_success:%Y-%m-%d %H:%M} UTC)")
    if stale:
        typer.echo(f"WARNING: building on stale source data: {'; '.join(stale)}", err=True)

    unrecognized = Counter(
        (f.source.value, f.city, f.status) for f in filings if f.filing_id in confirmed_ids and not is_recognized(f.status)
    )
    if unrecognized:
        listed = "; ".join(f"{src} {city}: '{s}' x{n}" for (src, city, s), n in unrecognized.most_common())
        typer.echo(
            f"WARNING: unrecognized source statuses (their leads are 'Verify first'; "
            f"classify them in engine/permit_status.py): {listed}",
            err=True,
        )

    no_trade = {c for source, _ in _active_sources(config) if source.get("trade_permits") is False for c in _source_cities(source)}
    detection = config.get("missing_permit_detection", {})
    projects, trade_leads = join_permits_into_projects(
        filings,
        min_days_since_building_permit=detection.get("min_days_since_building_permit", 5),
        max_days_since_building_permit=detection.get("max_days_since_building_permit", 180),
        cities_without_trade_permits=no_trade,
        confirmed_ids=confirmed_ids,
        lead_eligible_ids=lead_eligible_ids,
    )
    repo.save_build_results(projects, trade_leads, {f.filing_id: pid for pid, f, _ in stored})
    repo.upsert_coverage(_coverage_rows(config, cities))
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
            # Leads are already saved; only map pins are missing until the next build.
            typer.echo(f"  warning: geocoding skipped: {exc}", err=True)
        finally:
            geocoder.close()

    early = sum(1 for lead in trade_leads if lead.lead_stage == LeadStage.EARLY_TDLR_REGISTRATION)
    typer.echo(
        f"Built: {len(filings)} stored filings -> {len(projects)} projects -> "
        f"{len(trade_leads)} active trade leads ({early} early-stage TDLR); "
        f"assigned to {len(assigned)} tenant subscription(s)"
    )


_CONFIG_ARG = typer.Argument(..., help="Config file stem under configs/cities/, e.g. tx_dallas_metro")
_DB_OPTION = typer.Option(None, help="Overrides INGEST_DATABASE_URL env var")


@app.command("fetch-metro")
def fetch_metro(config_name: str = _CONFIG_ARG, database_url: str | None = _DB_OPTION) -> None:
    """Fetch stage only: pull every source and store it. Exit 2 if any source failed (others are still saved)."""
    config = _load_metro_config(config_name)
    failed = _fetch(config, _repo(database_url))
    if failed:
        typer.echo(f"PARTIAL: these sources kept their previous data: {', '.join(sorted(failed))}", err=True)
        raise typer.Exit(code=2)


@app.command("build-leads")
def build_leads(config_name: str = _CONFIG_ARG, database_url: str | None = _DB_OPTION) -> None:
    """Build stage only: rebuild projects, leads and scores from stored data. Never calls a permit source."""
    _build(_load_metro_config(config_name), _repo(database_url))


@app.command("audit-metro")
def audit_metro(
    config_name: str = _CONFIG_ARG,
    strict: bool = typer.Option(False, help="Exit with code 1 if any critical integrity invariant fails"),
    summary_file: Path | None = typer.Option(None, help="Optional path to append Markdown report (e.g. $GITHUB_STEP_SUMMARY)"),
    database_url: str | None = _DB_OPTION,
) -> None:
    """
    Automated data-integrity audit against Neon: checks per-source freshness,
    per-city coverage, closed-permit leaks, same-building/different-suite trade
    suspects, and contractor contact hygiene. Never calls external APIs.
    """
    config = _load_metro_config(config_name)
    engine = create_db_engine(database_url, env_var="INGEST_DATABASE_URL")
    report = run_metro_audit(engine, config)
    md = format_audit_markdown(report)
    typer.echo(md)
    if summary_file is not None:
        with summary_file.open("a", encoding="utf-8") as f:
            f.write(md + "\n")
    if strict and report.has_critical_issues:
        raise typer.Exit(code=1)


@app.command("hydrate-permits")
def hydrate_permits(
    config_name: str = _CONFIG_ARG,
    limit: int = typer.Option(10, help="Permits per batch"),
    delay: float = typer.Option(8.0, help="Polite delay in seconds between portal requests"),
    stale_days: int = typer.Option(7, help="Re-check cached portal records older than this many days"),
    city: str | None = typer.Option(None, help="Optional city filter, e.g. 'Fort Worth' or 'Dallas'"),
    continuous: bool = typer.Option(False, help="Keep trickling batches until the queue is empty"),
    pause_seconds: int = typer.Option(180, help="Pause between batches in --continuous mode (seconds)"),
    rebuild: bool = typer.Option(False, help="Run build-leads after each successful batch"),
    database_url: str | None = _DB_OPTION,
) -> None:
    """
    Step B (Index -> Hydrate): politely fetch official Accela record status and
    licensed contractor business names for qualified commercial building permits,
    caching results in Neon. Use --continuous for a gentle background trickle
    that stays under Accela's rate limit.
    """
    config = _load_metro_config(config_name)
    repo = _repo(database_url)
    all_supported = set(ACCELA_AGENCIES) | set(ENERGOV_AGENCIES) | set(ETRAKIT_AGENCIES)
    supported_cities = {j.split(",")[0].strip() for j in all_supported}
    configured_cities = {c.split(",")[0].strip() for c in _config_cities(config)}
    target_cities = supported_cities & configured_cities
    if city:
        target_cities = {c for c in target_cities if c.lower() == city.split(",")[0].strip().lower()}
    if not target_cities:
        typer.echo("No supported Accela/EnerGov/eTRAKiT cities selected.", err=True)
        raise typer.Exit(code=1)

    batch_num = 0
    while True:
        batch_num += 1
        queue = repo.filings_needing_hydration(target_cities, limit=limit, stale_days=stale_days)
        if not queue:
            typer.echo("Hydration queue is empty (all qualified permits are up to date).")
            return

        typer.echo(
            f"[batch {batch_num}] Hydrating {len(queue)} permit(s) across {', '.join(sorted(target_cities))} "
            f"(delay={delay:.1f}s)..."
        )
        accela = AccelaHydrator(delay_seconds=delay)
        fort_worth = FortWorthReportHydrator(delay_seconds=min(delay, 2.0))
        energov = EnerGovHydrator(delay_seconds=min(delay, 2.0))
        etrakit = ETrakitHydrator(delay_seconds=min(delay, 2.0))
        ok_count = 0
        with_gc = 0
        with_status = 0
        errors = 0
        hit_429 = False
        try:
            for filing_id, jurisdiction, permit_number in queue:
                if jurisdiction in FORT_WORTH_AGENCIES:
                    result = fort_worth.hydrate_permit(filing_id, jurisdiction, permit_number)
                elif jurisdiction in ENERGOV_AGENCIES:
                    result = energov.hydrate_permit(filing_id, jurisdiction, permit_number)
                elif jurisdiction in ETRAKIT_AGENCIES:
                    result = etrakit.hydrate_permit(filing_id, jurisdiction, permit_number)
                else:
                    result = accela.hydrate_permit(filing_id, jurisdiction, permit_number)
                repo.save_hydration(result)
                if result.last_error:
                    errors += 1
                    typer.echo(f"  [err] {jurisdiction} {permit_number}: {result.last_error}", err=True)
                    if "429" in result.last_error:
                        hit_429 = True
                        typer.echo("Rate limit (HTTP 429) hit; pausing batch to stay polite.", err=True)
                        break
                else:
                    ok_count += 1
                    if result.licensed_contractor_name:
                        with_gc += 1
                    if result.portal_status:
                        with_status += 1
                    typer.echo(
                        f"  [ok]  {jurisdiction} {permit_number} | status={result.portal_status or '-'} | "
                        f"gc={result.licensed_contractor_name or '-'} | app={result.applicant_company or '-'}"
                    )
        finally:
            accela.close()
            fort_worth.close()
            energov.close()
            etrakit.close()

        typer.echo(
            f"[batch {batch_num}] Hydrated: {ok_count}/{len(queue)} ok "
            f"({with_status} with status, {with_gc} with contractor, {errors} errors)."
        )
        if rebuild and ok_count > 0:
            _build(config, repo)

        if not continuous:
            if not rebuild:
                typer.echo(f"Run `municipal-intel build-leads {config_name}` to rebuild leads.")
            return

        sleep_for = max(pause_seconds, 300) if hit_429 else pause_seconds
        typer.echo(f"Sleeping {sleep_for}s before next polite batch...")
        time.sleep(sleep_for)


@app.command("sync-dallas-report")
def sync_dallas_report(
    config_name: str = _CONFIG_ARG,
    file: Path | None = typer.Option(None, help="Optional local DallasNow .xlsx file; omit to download Building Active live"),
    rebuild: bool = typer.Option(True, help="Run build-leads after importing the report"),
    database_url: str | None = _DB_OPTION,
) -> None:
    """
    Bulk-hydrate Dallas commercial building permits from DallasNow's official
    Building Active Excel report (status, Applicant Business Name, real
    Valuation, Parcel Number, and direct CapDetail URLs in one HTTP call).
    """
    config = _load_metro_config(config_name)
    repo = _repo(database_url)
    if file is not None:
        xlsx_bytes = file.read_bytes()
        typer.echo(f"Loaded local DallasNow report: {file} ({len(xlsx_bytes):,} bytes)")
    else:
        typer.echo("Downloading DallasNow Building Active report (reportID=8278, ALL districts)...")
        xlsx_bytes = fetch_dallas_active_report_xlsx()
        typer.echo(f"Downloaded {len(xlsx_bytes):,} bytes")

    rows = parse_dallas_report_xlsx(xlsx_bytes)
    typer.echo(f"Parsed {len(rows)} commercial building rows from DallasNow report")
    matched, with_app, val_filled = repo.apply_dallas_report_rows(rows)
    typer.echo(
        f"Applied to Neon: {matched} matched stored Dallas permits "
        f"({with_app} with Applicant Business Name, {val_filled} valuations backfilled)."
    )
    if rebuild and matched > 0:
        _build(config, repo)


@app.command("sync-fort-worth-report")
def sync_fort_worth_report(
    config_name: str = _CONFIG_ARG,
    days: int = typer.Option(30, help="Lookback window in days (chunked in 30-day PDF pulls)"),
    file: Path | None = typer.Option(None, help="Optional local DEV_Web_Pbuild.pdf; omit to download live"),
    rebuild: bool = typer.Option(True, help="Run build-leads after importing the report"),
    database_url: str | None = _DB_OPTION,
) -> None:
    """
    Bulk-hydrate Fort Worth commercial building permits from Accela's public
    Building Permits PDF report (`reportID=761`, bypassing Cloudflare-blocked
    CapDetail.aspx) for official status and licensed GC business names.
    """
    config = _load_metro_config(config_name)
    repo = _repo(database_url)
    if file is not None:
        pdf_bytes = file.read_bytes()
        typer.echo(f"Loaded local Fort Worth report: {file} ({len(pdf_bytes):,} bytes)")
        rows = parse_fort_worth_building_report_pdf(pdf_bytes)
    else:
        typer.echo(f"Downloading Fort Worth Building Permits PDF report (reportID=761, last {days} days)...")
        rows = fetch_fort_worth_building_report_rows(days=days)

    typer.echo(f"Parsed {len(rows)} commercial building rows from Fort Worth report")
    matched, with_gc, val_filled = repo.apply_fort_worth_report_rows(rows)
    typer.echo(
        f"Applied to Neon: {matched} matched stored Fort Worth permits "
        f"({with_gc} with licensed GC, {val_filled} valuations backfilled)."
    )
    if rebuild and matched > 0:
        _build(config, repo)


@app.command("enrich-contractors")
def enrich_contractors(
    limit: int = typer.Option(100, help="Max unenriched contractors/companies to check per source"),
    database_url: str | None = _DB_OPTION,
) -> None:
    """
    Enrich cached contractors and hydrated applicant companies with verified
    business phone numbers and websites:
      1. Texas TDLR All Licenses (free, official state open data)
      2. Google Places API (New), when GOOGLE_PLACES_API_KEY is configured
    """
    import os
    import httpx

    repo = _repo(database_url)
    pending = repo.contractors_needing_tdlr_enrichment(limit=limit)
    if not pending:
        typer.echo("All cached contractors have already been checked against TDLR.")
    else:
        typer.echo(f"Checking {len(pending)} cached company profile(s) against Texas TDLR...")
        matched = 0
        with httpx.Client(timeout=15.0, headers={"User-Agent": "MinLane/1.0 (+https://minlane.com)"}) as client:
            for cid, company_name in pending:
                hit = lookup_tdlr_business(company_name, client=client)
                repo.save_contractor_tdlr_enrichment(
                    cid,
                    business_phone=hit.business_phone if hit else None,
                    tdlr_license_number=hit.license_number if hit else None,
                    tdlr_license_type=hit.license_type if hit else None,
                )
                if hit:
                    matched += 1
                    typer.echo(f"  [tdlr] {company_name} -> {hit.business_phone} ({hit.license_type} #{hit.license_number})")
        typer.echo(f"TDLR enrichment complete: {matched}/{len(pending)} matched with verified business phone.")

    places_key = os.getenv("GOOGLE_PLACES_API_KEY", "").strip()
    if not places_key:
        typer.echo("GOOGLE_PLACES_API_KEY not set — skipping Google Places business phone/website enrichment.")
    else:
        places_pending = repo.contractors_needing_places_enrichment(limit=limit)
        if not places_pending:
            typer.echo("All cached contractors are up to date on Google Places (30-day window).")
        else:
            typer.echo(f"Checking {len(places_pending)} cached company profile(s) via Google Places API...")
            places_matched = 0
            with httpx.Client(timeout=15.0) as client:
                for cid, company_name in places_pending:
                    hit = lookup_google_place_business(company_name, places_key, client=client)
                    repo.save_contractor_places_enrichment(
                        cid,
                        place_id=hit.place_id if hit else None,
                        business_phone=hit.business_phone if hit else None,
                        business_website=hit.business_website if hit else None,
                    )
                    if hit:
                        places_matched += 1
                        typer.echo(
                            f"  [places] {company_name} -> phone={hit.business_phone or '-'} | web={hit.business_website or '-'}"
                        )
            typer.echo(f"Google Places enrichment complete: {places_matched}/{len(places_pending)} matched.")

    # Step 3: Two-tier Bid-Desk & Estimator enrichment for companies with a verified website.
    bid_pending = repo.contractors_needing_bid_desk_enrichment(limit=limit)
    if not bid_pending:
        typer.echo("All contractors with websites are up to date on bid-desk enrichment (30-day window).")
        return

    hunter_key = os.getenv("HUNTER_API_KEY", "").strip()
    apollo_key = os.getenv("APOLLO_API_KEY", "").strip()
    typer.echo(
        f"Checking {len(bid_pending)} contractor website(s) for bid-desk / estimator contacts "
        f"(Hunter={'on' if hunter_key else 'off'}, Apollo={'on' if apollo_key else 'off'})..."
    )
    bid_matched = 0
    with httpx.Client(timeout=12.0, follow_redirects=True, headers={"User-Agent": "MinLane/1.0 (+https://minlane.com)"}) as client:
        for cid, company_name, website in bid_pending:
            web_hit = lookup_website_bid_desk(website, client=client)
            est_email = web_hit.estimating_email if web_hit else None
            est_phone = web_hit.estimating_phone if web_hit else None
            est_name = web_hit.estimator_name if web_hit else None
            est_title = web_hit.estimator_title if web_hit else None
            bid_portal = web_hit.bid_portal_url if web_hit else None
            src = "website" if web_hit else None

            # Tier 2 fallback: domain-gated verified estimator lookup when website didn't yield a named estimator/email.
            if (not est_name or not est_email) and hunter_key:
                h_hit = lookup_hunter_estimator(website, hunter_key, client=client)
                if h_hit:
                    est_email = h_hit.estimating_email or est_email
                    est_phone = est_phone or h_hit.estimating_phone
                    est_name = h_hit.estimator_name or est_name
                    est_title = h_hit.estimator_title or est_title
                    src = "hunter" if not src else f"{src}+hunter"
            if (not est_name or not est_email) and apollo_key:
                a_hit = lookup_apollo_estimator(website, apollo_key, client=client)
                if a_hit:
                    est_email = a_hit.estimating_email or est_email
                    est_name = a_hit.estimator_name or est_name
                    est_title = a_hit.estimator_title or est_title
                    src = "apollo" if not src else f"{src}+apollo"

            repo.save_contractor_bid_desk_enrichment(
                cid,
                estimating_email=est_email,
                estimating_phone=est_phone,
                estimator_name=est_name,
                estimator_title=est_title,
                bid_portal_url=bid_portal,
                bid_desk_source=src,
            )
            if est_email or est_phone or est_name or bid_portal:
                bid_matched += 1
                typer.echo(
                    f"  [bid-desk:{src}] {company_name} -> "
                    f"estimator={est_name or '-'} | email={est_email or '-'} | portal={bid_portal or '-'}"
                )
    typer.echo(f"Bid-desk enrichment complete: {bid_matched}/{len(bid_pending)} matched.")


@app.command("send-digest")
def send_digest(
    dry_run: bool = typer.Option(False, help="Render and print digest summary without sending emails"),
    force: bool = typer.Option(False, help="Send even on weekends (Saturday/Sunday CT)"),
    max_call: int = typer.Option(5, help="Max total daily leads per email (matches Today's 5-job goal)"),
    max_early: int = typer.Option(2, help="Max Early-TDLR leads included in the 5-job daily digest"),
    database_url: str | None = _DB_OPTION,
) -> None:
    """
    Send the Mon-Fri 7:00 AM Daily Digest email (matching Today 1-for-1) to every
    active or trialing tenant member via Resend. Deduplicates by (tenant, email, CT date).
    """
    import os
    from zoneinfo import ZoneInfo
    from sqlalchemy import text as sa_text
    from municipal_intel.adapters.notifications.daily_digest import clean_digest_title

    load_dotenv(BACKEND_ROOT / ".env")
    api_key = os.getenv("RESEND_API_KEY", "").strip()
    from_addr = os.getenv("DIGEST_FROM_EMAIL", DEFAULT_FROM).strip() or DEFAULT_FROM
    if not dry_run and not api_key:
        typer.echo("RESEND_API_KEY not set — skipping live digest delivery (use --dry-run to preview).")
        return

    engine = create_db_engine(database_url, env_var="INGEST_DATABASE_URL")
    today_dfw = datetime.now(ZoneInfo("America/Chicago")).date()
    if not force and not dry_run and today_dfw.weekday() >= 5:
        typer.echo(f"Today ({today_dfw}) is a weekend CT — skipping weekday Daily Digest (pass --force to override).")
        return
    sent_count = 0
    skipped_already = 0
    skipped_empty = 0

    with engine.connect() as conn:
        recipients = conn.execute(sa_text("SELECT tenant_id, tenant_name, recipient_email FROM municipal_digest_recipients()")).all()
        if not recipients:
            typer.echo("No eligible active/trialing tenant recipients found.")
            return

        by_tenant: dict[UUID, list[tuple[str, str]]] = {}
        for tid, tname, email in recipients:
            by_tenant.setdefault(tid, []).append((tname, email))

        for tid, members in by_tenant.items():
            tname = members[0][0]
            rows = conn.execute(
                sa_text(
                    "SELECT bucket, project_id, title, address, jurisdiction, value_usd, area_sqft, "
                    "priority, trades, contact_name, contact_role, contact_phone, "
                    "contact_email, estimator_name, bid_portal_url, record_url "
                    "FROM municipal_tenant_digest_leads(:tid, :mc, :me)"
                ),
                {"tid": str(tid), "mc": max_call * 3, "me": max_early * 3},
            ).all()
            raw_leads = [
                DigestLead(
                    bucket=r[0],
                    project_id=r[1],
                    title=clean_digest_title(r[2], r[3]),
                    address=r[3],
                    jurisdiction=r[4],
                    value_usd=r[5],
                    area_sqft=r[6],
                    priority=r[7],
                    trades=list(r[8] or []),
                    contact_name=r[9],
                    contact_role=r[10],
                    contact_phone=r[11],
                    contact_email=r[12],
                    estimator_name=r[13],
                    bid_portal_url=r[14],
                    record_url=r[15],
                )
                for r in rows
                if (r[9] or "").strip()  # Require a named company, matching Today
            ]
            # Cap combined digest to max_call (5) leads: up to max_early (2) early + remaining direct calls.
            early_picked = [l for l in raw_leads if l.bucket == "early"][:max_early]
            seen_ids = {l.project_id for l in early_picked}
            call_picked = [l for l in raw_leads if l.bucket == "call" and l.project_id not in seen_ids][
                : max(0, max_call - len(early_picked))
            ]
            leads = early_picked + call_picked
            if not leads:
                skipped_empty += len(members)
                continue

            for _, email in members:
                subject, html_body, text_body = render_digest_email(
                    tname, leads, today_dfw, recipient_email=email
                )
                already = conn.execute(
                    sa_text(
                        "SELECT 1 FROM digest_deliveries "
                        "WHERE tenant_id = :tid AND recipient_email = :email AND sent_date = :d"
                    ),
                    {"tid": str(tid), "email": email, "d": today_dfw},
                ).first()
                if already and not dry_run:
                    skipped_already += 1
                    continue
                if dry_run:
                    typer.echo(f"[dry-run] tenant={tname} | leads={len(leads)} | subject={subject}")
                    for item in leads:
                        typer.echo(f"    [{item.bucket}] {item.title[:60]} ({item.jurisdiction}) | who={item.contact_name or '-'}")
                    sent_count += 1
                    continue

                provider_id = send_via_resend(
                    api_key=api_key,
                    to_email=email,
                    subject=subject,
                    html_body=html_body,
                    text_body=text_body,
                    from_addr=from_addr,
                    unsubscribe_url=unsubscribe_url_for(email),
                )
                conn.execute(
                    sa_text(
                        "INSERT INTO digest_deliveries (tenant_id, recipient_email, sent_date, lead_count, provider_id) "
                        "VALUES (:tid, :email, :d, :cnt, :pid) ON CONFLICT DO NOTHING"
                    ),
                    {"tid": str(tid), "email": email, "d": today_dfw, "cnt": len(leads), "pid": provider_id},
                )
                conn.commit()
                sent_count += 1
                typer.echo(f"  [sent] tenant={tname} | leads={len(leads)} | id={provider_id}")

    typer.echo(
        f"Digest complete ({'dry-run' if dry_run else 'live'}): "
        f"{sent_count} sent, {skipped_already} already sent today, {skipped_empty} quiet."
    )


@app.command("expire-trials")
def expire_trials(
    dry_run: bool = typer.Option(False, help="Preview expired trials without updating DB or sending email"),
    database_url: str | None = _DB_OPTION,
) -> None:
    """
    Daily cron (6:30 AM CT): automatically downgrade expired 14-day trials to
    FREE_WEEKLY (never locking users out), enroll them in Free Monday Radar,
    and send one transition email via Resend.
    """
    import os
    from sqlalchemy import text as sa_text

    load_dotenv(BACKEND_ROOT / ".env")
    api_key = os.getenv("RESEND_API_KEY", "").strip()
    from_addr = os.getenv("DIGEST_FROM_EMAIL", DEFAULT_FROM).strip() or DEFAULT_FROM
    engine = create_db_engine(database_url, env_var="INGEST_DATABASE_URL")

    with engine.connect() as conn:
        if dry_run:
            rows = conn.execute(
                sa_text(
                    "SELECT t.tenant_id, t.name, lower(btrim(m.external_user_id)) "
                    "FROM tenants t JOIN tenant_memberships m ON m.tenant_id = t.tenant_id "
                    "WHERE t.plan_status = 'TRIALING' AND t.trial_ends_at IS NOT NULL AND t.trial_ends_at < now()"
                )
            ).all()
            typer.echo(f"[dry-run] {len(rows)} expired trial member(s) would downgrade to FREE_WEEKLY.")
            return

        rows = conn.execute(sa_text("SELECT tenant_id, tenant_name, recipient_email FROM municipal_expire_trials()")).all()
        conn.commit()
        if not rows:
            typer.echo("No expired trials to downgrade.")
            return

        sent = 0
        for _, tname, email in rows:
            if not api_key:
                typer.echo(f"  [downgraded, no RESEND_API_KEY] {tname} ({email}) -> FREE_WEEKLY")
                continue
            subject, html_body, text_body = render_trial_ended_email(tname, recipient_email=email)
            pid = send_via_resend(
                api_key=api_key,
                to_email=email,
                subject=subject,
                html_body=html_body,
                text_body=text_body,
                from_addr=from_addr,
                unsubscribe_url=unsubscribe_url_for(email),
            )
            sent += 1
            typer.echo(f"  [downgraded+sent] {tname} ({email}) -> FREE_WEEKLY (id={pid})")
        typer.echo(f"Expired trials processed: {len(rows)} downgraded, {sent} notified.")


@app.command("send-monday-radar")
def send_monday_radar(
    dry_run: bool = typer.Option(False, help="Render and print Monday Radar without sending emails"),
    force: bool = typer.Option(False, help="Send even if today is not Monday (CT)"),
    max_leads: int = typer.Option(3, help="Top Texas projects to include in Free Monday Radar"),
    database_url: str | None = _DB_OPTION,
) -> None:
    """
    Monday 7:00 AM CT Free Radar: send the top 5 DFW commercial projects of the
    week to all free_weekly subscribers with GC contacts masked and a $19
    Stripe unlock link.
    """
    import os
    from zoneinfo import ZoneInfo
    from sqlalchemy import text as sa_text

    load_dotenv(BACKEND_ROOT / ".env")
    today_dfw = datetime.now(ZoneInfo("America/Chicago")).date()
    if today_dfw.weekday() != 0 and not force and not dry_run:
        typer.echo(f"Today ({today_dfw}) is not Monday CT — skipping Monday Radar (pass --force to override).")
        return

    api_key = os.getenv("RESEND_API_KEY", "").strip()
    from_addr = os.getenv("DIGEST_FROM_EMAIL", DEFAULT_FROM).strip() or DEFAULT_FROM
    stripe_link = os.getenv("STRIPE_UNLOCK_PAYMENT_LINK", "").strip() or None
    if not dry_run and not api_key:
        typer.echo("RESEND_API_KEY not set — skipping live Monday Radar delivery.")
        return

    engine = create_db_engine(database_url, env_var="INGEST_DATABASE_URL")
    sent = 0
    skipped = 0
    with engine.connect() as conn:
        lead_rows = conn.execute(
            sa_text(
                "SELECT project_id, title, jurisdiction, value_usd, area_sqft, stage, priority, trades "
                "FROM municipal_monday_radar_leads(:n)"
            ),
            {"n": max_leads},
        ).all()
        leads = [
            RadarLead(
                project_id=r[0],
                title=r[1],
                jurisdiction=r[2],
                value_usd=r[3],
                area_sqft=r[4],
                stage=r[5],
                priority=r[6],
                trades=list(r[7] or []),
            )
            for r in lead_rows
        ]
        if not leads:
            typer.echo("No qualifying projects for Monday Radar.")
            return

        subs = conn.execute(
            sa_text(
                "SELECT r.email FROM radar_subscribers r "
                "WHERE r.plan = 'free_weekly' AND r.unsubscribed_at IS NULL "
                "AND NOT EXISTS (SELECT 1 FROM email_unsubscribes u WHERE u.email = lower(btrim(r.email))) "
                "ORDER BY r.email"
            )
        ).all()
        if not subs:
            typer.echo("No active free_weekly radar subscribers.")
            return

        for (email,) in subs:
            already = conn.execute(
                sa_text("SELECT 1 FROM radar_deliveries WHERE recipient_email = :e AND sent_date = :d"),
                {"e": email, "d": today_dfw},
            ).first()
            if already and not dry_run:
                skipped += 1
                continue
            subject, html_body, text_body = render_monday_radar_email(
                email, leads, today_dfw, stripe_unlock_base_url=stripe_link
            )
            if dry_run:
                typer.echo(f"[dry-run] to={email} | leads={len(leads)} | subject={subject}")
                sent += 1
                continue
            pid = send_via_resend(
                api_key=api_key,
                to_email=email,
                subject=subject,
                html_body=html_body,
                text_body=text_body,
                from_addr=from_addr,
                unsubscribe_url=unsubscribe_url_for(email),
            )
            conn.execute(
                sa_text(
                    "INSERT INTO radar_deliveries (recipient_email, sent_date, lead_count, provider_id) "
                    "VALUES (:e, :d, :cnt, :pid) ON CONFLICT DO NOTHING"
                ),
                {"e": email, "d": today_dfw, "cnt": len(leads), "pid": pid},
            )
            conn.commit()
            sent += 1
    typer.echo(f"Monday Radar complete ({'dry-run' if dry_run else 'live'}): {sent} sent, {skipped} already sent.")


@app.command("send-hot-alerts")
def send_hot_alerts(
    dry_run: bool = typer.Option(False, help="Preview alerts without sending emails"),
    database_url: str | None = _DB_OPTION,
) -> None:
    """
    Send immediate email alerts for new high-priority leads (priority >= 80, Call-first
    criteria, filed within 7 days) not yet notified. Run after every build-leads, or on
    its own schedule (e.g., hourly). Idempotent: won't re-alert on the same project.
    """
    import os
    from collections import defaultdict
    from sqlalchemy import text as sa_text

    load_dotenv(BACKEND_ROOT / ".env")
    api_key = os.getenv("RESEND_API_KEY", "").strip()
    from_addr = os.getenv("DIGEST_FROM_EMAIL", DEFAULT_FROM).strip() or DEFAULT_FROM
    if not dry_run and not api_key:
        typer.echo("RESEND_API_KEY not set — skipping live hot alert delivery.")
        return

    engine = create_db_engine(database_url, env_var="INGEST_DATABASE_URL")
    total_sent = 0

    with engine.connect() as conn:
        rows = conn.execute(sa_text(
            "SELECT tenant_id, tenant_name, recipient_email, project_id, title, address, "
            "jurisdiction, value_usd, area_sqft, priority, trades, contact_name, contact_phone, record_url "
            "FROM municipal_hot_alert_leads()"
        )).all()

        if not rows:
            typer.echo("No new hot leads to alert on.")
            return

        # Group rows by (tenant_id, recipient_email) → list of leads
        by_recipient: dict[tuple[str, str, str], list] = defaultdict(list)
        for r in rows:
            key = (str(r[0]), r[1], r[2])  # tenant_id, tenant_name, email
            by_recipient[key].append(r)

        for (tenant_id, tenant_name, email), lead_rows in by_recipient.items():
            leads = [
                HotAlertLead(
                    project_id=r[3],
                    title=clean_digest_title(r[4], r[5]),
                    address=r[5],
                    jurisdiction=r[6],
                    value_usd=r[7],
                    area_sqft=r[8],
                    priority=r[9],
                    trades=list(r[10] or []),
                    contact_name=r[11],
                    contact_phone=r[12],
                    record_url=r[13],
                )
                for r in lead_rows
            ]

            if dry_run:
                typer.echo(f"[dry-run] to={email} tenant={tenant_name} hot_leads={len(leads)}")
                for lead in leads:
                    typer.echo(f"    - {lead.title[:60]} ({lead.jurisdiction}) priority={lead.priority}")
                total_sent += 1
                continue

            subject, html_body, text_body = render_hot_alert_email(tenant_name, leads)
            pid = send_via_resend(
                api_key=api_key,
                to_email=email,
                subject=subject,
                html_body=html_body,
                text_body=text_body,
                from_addr=from_addr,
            )

            # Mark all alerted projects as sent
            for lead in leads:
                conn.execute(
                    sa_text(
                        "INSERT INTO tenant_hot_lead_alert_log (tenant_id, project_id) "
                        "VALUES (:tid, :pid) ON CONFLICT DO NOTHING"
                    ),
                    {"tid": tenant_id, "pid": lead.project_id},
                )
            conn.commit()
            total_sent += 1
            typer.echo(f"  [sent] tenant={tenant_name} leads={len(leads)} id={pid}")

    typer.echo(f"Hot alerts complete ({'dry-run' if dry_run else 'live'}): {total_sent} sent.")


@app.command("send-follow-up-nudges")
def send_follow_up_nudges(
    min_days: int = typer.Option(3, help="Days in CONTACTED/BIDDING without update before nudge fires"),
    dry_run: bool = typer.Option(False, help="Preview nudges without sending emails"),
    database_url: str | None = _DB_OPTION,
) -> None:
    """
    Send daily follow-up reminders for leads stuck in CONTACTED or BIDDING for
    min_days without an update. Respects dismissed nudges. Deduplicates by
    (tenant, recipient, CT date) so it's safe to run multiple times per day.
    """
    import os
    from zoneinfo import ZoneInfo
    from sqlalchemy import text as sa_text

    load_dotenv(BACKEND_ROOT / ".env")
    api_key = os.getenv("RESEND_API_KEY", "").strip()
    from_addr = os.getenv("DIGEST_FROM_EMAIL", DEFAULT_FROM).strip() or DEFAULT_FROM
    if not dry_run and not api_key:
        typer.echo("RESEND_API_KEY not set — skipping live nudge delivery.")
        return

    engine = create_db_engine(database_url, env_var="INGEST_DATABASE_URL")
    today_dfw = datetime.now(ZoneInfo("America/Chicago")).date()
    total_sent = 0
    skipped_already = 0

    with engine.connect() as conn:
        recipients = conn.execute(
            sa_text("SELECT tenant_id, tenant_name, recipient_email FROM municipal_digest_recipients()")
        ).all()

        if not recipients:
            typer.echo("No eligible recipients.")
            return

        # Gather one tenant → all members mapping
        from collections import defaultdict
        by_tenant: dict[str, tuple[str, list[str]]] = {}
        for tid, tname, email in recipients:
            tid_str = str(tid)
            if tid_str not in by_tenant:
                by_tenant[tid_str] = (tname, [])
            by_tenant[tid_str][1].append(email)

        for tenant_id, (tenant_name, emails) in by_tenant.items():
            rows = conn.execute(
                sa_text(
                    "SELECT project_id, title, address, jurisdiction, current_status, "
                    "days_since_update, note, contact_name, record_url "
                    "FROM municipal_follow_up_nudge_leads(:tid, :days)"
                ),
                {"tid": tenant_id, "days": min_days},
            ).all()

            if not rows:
                continue

            leads = [
                NudgeLead(
                    project_id=r[0],
                    title=r[1],
                    address=r[2],
                    jurisdiction=r[3],
                    current_status=r[4],
                    days_since_update=r[5],
                    note=r[6],
                    contact_name=r[7],
                    record_url=r[8],
                )
                for r in rows
            ]

            for email in emails:
                already = conn.execute(
                    sa_text(
                        "SELECT 1 FROM nudge_deliveries "
                        "WHERE tenant_id = :tid AND recipient_email = :email AND sent_date = :d"
                    ),
                    {"tid": tenant_id, "email": email, "d": today_dfw},
                ).first()
                if already and not dry_run:
                    skipped_already += 1
                    continue

                if dry_run:
                    typer.echo(f"[dry-run] to={email} tenant={tenant_name} nudge_leads={len(leads)}")
                    for lead in leads:
                        typer.echo(f"    - {lead.title[:50]} status={lead.current_status} days={lead.days_since_update}")
                    total_sent += 1
                    continue

                subject, html_body, text_body = render_follow_up_nudge_email(tenant_name, leads)
                pid = send_via_resend(
                    api_key=api_key,
                    to_email=email,
                    subject=subject,
                    html_body=html_body,
                    text_body=text_body,
                    from_addr=from_addr,
                )
                conn.execute(
                    sa_text(
                        "INSERT INTO nudge_deliveries (tenant_id, recipient_email, sent_date, lead_count, provider_id) "
                        "VALUES (:tid, :email, :d, :cnt, :pid) ON CONFLICT DO NOTHING"
                    ),
                    {"tid": tenant_id, "email": email, "d": today_dfw, "cnt": len(leads), "pid": pid},
                )
                conn.commit()
                total_sent += 1
                typer.echo(f"  [sent] tenant={tenant_name} nudges={len(leads)} id={pid}")

    typer.echo(
        f"Follow-up nudges complete ({'dry-run' if dry_run else 'live'}): "
        f"{total_sent} sent, {skipped_already} already sent today."
    )


@app.command("run-metro")
def run_metro(config_name: str = _CONFIG_ARG, database_url: str | None = _DB_OPTION) -> None:
    """
    Fetch, build, then audit (on PostgreSQL). The build always runs on the best
    stored data, even when some sources failed to fetch (exit code 2 reports that).
    """
    config = _load_metro_config(config_name)
    engine = create_db_engine(database_url, env_var="INGEST_DATABASE_URL")
    repo = MetroRepository(create_session_factory(engine))
    failed = _fetch(config, repo)
    _build(config, repo)
    if engine.dialect.name == "postgresql":
        report = run_metro_audit(engine, config)
        typer.echo(format_audit_markdown(report))
        if report.has_critical_issues:
            typer.echo("CRITICAL: data-integrity audit failed.", err=True)
            raise typer.Exit(code=1)
    if failed:
        typer.echo(f"PARTIAL: these sources kept their previous data: {', '.join(sorted(failed))}", err=True)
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
