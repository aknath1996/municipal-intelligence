"""
Data access layer for the metro permit pipeline. Converts between domain
Pydantic models (Project, PermitFiling, TradeLead) and the SQLAlchemy ORM
tables in persistence/tables.py.
"""

import json
from datetime import datetime, timedelta, timezone
from typing import Optional
from uuid import UUID

from sqlalchemy import func, insert, inspect, or_, text, update
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session, sessionmaker

from municipal_intel.adapters.geocoding.census import AddressInput
from municipal_intel.adapters.hydrators.accela import AccelaHydrationResult, normalize_company_name
from municipal_intel.adapters.hydrators.dallas_reports import DallasReportRow
from municipal_intel.adapters.hydrators.fort_worth_reports import FortWorthReportRow
from municipal_intel.domain.models import PermitFiling, PermitSourceSystem, Project, TradeLead
from municipal_intel.engine.permit_status import CANCELLED_STATUSES
from municipal_intel.persistence.tables import (
    ContractorTable,
    CoverageAreaTable,
    PermitFilingTable,
    PermitHydrationTable,
    ProjectTable,
    SourceFetchStatusTable,
    TenantMembershipTable,
    TenantSubscriptionTable,
    TenantTable,
    TenantTradeLeadTable,
    TradeLeadTable,
    TradePermitTimingTable,
)

_UPSERT_CHUNK_SIZE = 500
WATCHED_TIMING_TRADES = ("COMMERCIAL_HVAC", "ELECTRICAL_UPGRADE", "PLUMBING")


def _percentile(sorted_values: list[float], fraction: float) -> float:
    """Linear-interpolated percentile (same method as Postgres percentile_cont)."""
    position = (len(sorted_values) - 1) * fraction
    low = int(position)
    high = min(low + 1, len(sorted_values) - 1)
    return sorted_values[low] + (sorted_values[high] - sorted_values[low]) * (position - low)


def compute_trade_timing(rows, min_samples: int) -> dict[tuple[str, str], tuple[float, float, int]]:
    """rows: (jurisdiction, project_id, trade, is_building_permit, filed_date) -> {(city, trade): (median, p75, n)}."""
    first_building: dict[str, datetime] = {}
    city_of: dict[str, str] = {}
    for jurisdiction, project_id, _trade, is_building, filed in rows:
        city_of[project_id] = jurisdiction
        if is_building and (project_id not in first_building or filed < first_building[project_id]):
            first_building[project_id] = filed

    first_trade: dict[tuple[str, str], datetime] = {}
    for _jurisdiction, project_id, trade, _is_building, filed in rows:
        start = first_building.get(project_id)
        if trade not in WATCHED_TIMING_TRADES or start is None or filed < start:
            continue
        key = (project_id, trade)
        if key not in first_trade or filed < first_trade[key]:
            first_trade[key] = filed

    gaps: dict[tuple[str, str], list[float]] = {}
    for (project_id, trade), filed in first_trade.items():
        days = (filed - first_building[project_id]).total_seconds() / 86400
        gaps.setdefault((city_of[project_id], trade), []).append(days)

    result = {}
    for key, values in gaps.items():
        if len(values) >= min_samples:
            values.sort()
            result[key] = (round(_percentile(values, 0.5), 1), round(_percentile(values, 0.75), 1), len(values))
    return result


def _utc(value: Optional[datetime]) -> Optional[datetime]:
    """SQLite drops time zones; stored timestamps are UTC."""
    return value.replace(tzinfo=timezone.utc) if value is not None and value.tzinfo is None else value


def _bulk_upsert(session: Session, table: type, key: str, rows: list[dict]) -> None:
    """Batched INSERT ... ON CONFLICT DO UPDATE; avoids a round trip per row on Neon."""
    if not rows:
        return
    dialect = session.get_bind().dialect.name
    if dialect == "postgresql":
        insert_fn = postgresql_insert
    elif dialect == "sqlite":
        insert_fn = sqlite_insert
    else:
        raise RuntimeError(f"Bulk upsert is not supported for dialect '{dialect}'")

    for start in range(0, len(rows), _UPSERT_CHUNK_SIZE):
        statement = insert_fn(table).values(rows[start : start + _UPSERT_CHUNK_SIZE])
        statement = statement.on_conflict_do_update(
            index_elements=[key],
            set_={
                column: statement.excluded[column] for column in rows[0] if column != key
            },
        )
        session.execute(statement)


SOURCE_STATE_IN_WINDOW = "IN_WINDOW"
SOURCE_STATE_RECHECKED = "RECHECKED"


def _filing_row(filing: PermitFiling) -> dict:
    """Source columns of a filing (no project link, no source_state)."""
    return {
        "filing_id": filing.filing_id,
        "source": filing.source.value,
        "external_permit_number": filing.external_permit_number,
        "permit_type_raw": filing.permit_type_raw,
        "trade": filing.trade,
        "is_building_permit": filing.is_building_permit,
        "status": filing.status,
        "filed_date": filing.filed_date,
        "raw_street_address": filing.raw_street_address,
        "normalized_address_key": filing.normalized_address_key,
        "city": filing.city,
        "state": filing.state,
        "zip_code": filing.zip_code,
        "valuation_usd": filing.valuation_usd,
        "area_sqft": filing.area_sqft,
        "contractor_raw": filing.contractor_raw,
        "work_description": filing.work_description,
        "project_name": filing.project_name,
        "tdlr_parties": filing.tdlr_parties,
        "tdlr_schedule": filing.tdlr_schedule,
        "parcel_key": filing.parcel_key,
        "source_url": filing.source_url,
        "ingested_at": filing.ingested_at,
    }


def _save_projects_and_leads(session: Session, projects: list[Project], trade_leads: list[TradeLead]) -> None:
    """Upsert projects and leads; deactivate active leads in these cities that the join no longer raises."""
    active_lead_ids = {lead.lead_id for lead in trade_leads}
    jurisdictions = {project.jurisdiction for project in projects}
    if jurisdictions:
        existing_leads = (
            session.query(TradeLeadTable)
            .join(ProjectTable)
            .filter(ProjectTable.jurisdiction.in_(jurisdictions), TradeLeadTable.is_active.is_(True))
            .all()
        )
        for existing_lead in existing_leads:
            if existing_lead.lead_id not in active_lead_ids:
                existing_lead.is_active = False
                existing_lead.updated_at = datetime.now(timezone.utc)

    _bulk_upsert(
        session,
        ProjectTable,
        "project_id",
        [
            {
                "project_id": project.project_id,
                "canonical_address": project.canonical_address,
                "normalized_address_key": project.normalized_address_key,
                "jurisdiction": project.jurisdiction,
                "metro_quadrant": project.metro_quadrant,
                "zip_code": project.zip_code,
                "latest_valuation_usd": project.latest_valuation_usd,
                "latest_area_sqft": project.latest_area_sqft,
                "contractor_raw": project.contractor_raw,
                "building_permit_filed_date": project.building_permit_filed_date,
                "signal_filing_id": project.signal_filing_id,
                "signal_check": project.signal_check,
                "other_building_permits": project.other_building_permits,
                "size_band": project.size_band,
                "created_at": project.created_at,
                "updated_at": project.updated_at,
            }
            for project in projects
        ],
    )
    _bulk_upsert(
        session,
        TradeLeadTable,
        "lead_id",
        [
            {
                "lead_id": lead.lead_id,
                "project_id": lead.project_id,
                "trade": lead.trade,
                "lead_stage": lead.lead_stage.value,
                "priority_score": lead.priority_score,
                "missing_permit_types": json.dumps(lead.missing_permit_types),
                "days_since_building_permit": lead.days_since_building_permit,
                "estimated_scope_summary": lead.estimated_scope_summary,
                "source_filing_ids": json.dumps(lead.source_filing_ids),
                "same_parcel_permit": lead.same_parcel_permit,
                "is_active": lead.is_active,
                "created_at": lead.created_at,
                "updated_at": lead.updated_at,
            }
            for lead in trade_leads
        ],
    )


class MetroRepository:
    def __init__(self, session_factory: sessionmaker[Session]):
        self._session_factory = session_factory

    def save_join_results(
        self,
        projects: list[Project],
        filings: list[PermitFiling],
        trade_leads: list[TradeLead],
    ) -> None:
        """
        Persist filings and one join of them in a single step (tests and
        replays). The pipeline uses save_source_fetch() and
        save_build_results() so fetching and building stay independent.
        """
        filing_project = {fid: p.project_id for p in projects for fid in p.filing_ids}
        with self._session_factory() as session:
            _bulk_upsert(
                session,
                PermitFilingTable,
                "filing_id",
                [
                    {**_filing_row(f), "project_id": filing_project.get(f.filing_id)}
                    for f in filings
                    if f.filing_id in filing_project
                ],
            )
            _save_projects_and_leads(session, projects, trade_leads)
            session.commit()

    def save_source_fetch(
        self,
        source: PermitSourceSystem,
        cities: set[str],
        fetched: list[PermitFiling],
        rechecked: list[PermitFiling],
    ) -> None:
        """
        Store one source's successful fetch. Its stored rows for these cities
        lose their state first, so only the records the source returned this
        time are IN_WINDOW (window fetch) or RECHECKED (looked up by number).
        Existing project links are kept; the build stage maintains them.
        """
        fetched_ids = {f.filing_id for f in fetched}
        with self._session_factory() as session:
            session.query(PermitFilingTable).filter(
                PermitFilingTable.source == source.value, PermitFilingTable.city.in_(cities)
            ).update({PermitFilingTable.source_state: None}, synchronize_session=False)
            rows = [{**_filing_row(f), "source_state": SOURCE_STATE_IN_WINDOW} for f in fetched]
            rows += [
                {**_filing_row(f), "source_state": SOURCE_STATE_RECHECKED}
                for f in rechecked
                if f.filing_id not in fetched_ids
            ]
            _bulk_upsert(session, PermitFilingTable, "filing_id", rows)
            session.commit()

    def record_source_fetch(self, source_id: str, ok: bool, rows: int = 0, error: Optional[str] = None) -> None:
        now = datetime.now(timezone.utc)
        with self._session_factory() as session:
            row = session.get(SourceFetchStatusTable, source_id)
            if row is None:
                row = SourceFetchStatusTable(source_id=source_id)
                session.add(row)
            row.last_attempt_at = now
            if ok:
                row.last_success_at = now
                row.last_rows = rows
                row.last_error = None
            else:
                row.last_error = (error or "")[:1000]
            session.commit()

    def source_fetch_status(self) -> dict[str, tuple[Optional[datetime], Optional[datetime], Optional[str]]]:
        """source_id -> (last_attempt_at, last_success_at, last_error)."""
        with self._session_factory() as session:
            return {
                row.source_id: (_utc(row.last_attempt_at), _utc(row.last_success_at), row.last_error)
                for row in session.query(SourceFetchStatusTable).all()
            }

    def save_build_results(
        self,
        projects: list[Project],
        trade_leads: list[TradeLead],
        current_project_ids: dict[str, Optional[str]],
    ) -> None:
        """Persist a build from stored filings: projects, leads, and changed filing-to-project links only."""
        moved = [
            {"filing_id": fid, "project_id": p.project_id}
            for p in projects
            for fid in p.filing_ids
            if current_project_ids.get(fid) != p.project_id
        ]
        with self._session_factory() as session:
            _save_projects_and_leads(session, projects, trade_leads)
            if moved:
                session.execute(update(PermitFilingTable), moved)
            session.commit()

    def stored_filings(self, cities: set[str]) -> list[tuple[Optional[str], PermitFiling, Optional[str]]]:
        """(project_id, filing, source_state) for every stored filing in these cities ("Fort Worth")."""
        if not cities:
            return []
        with self._session_factory() as session:
            has_hydration = inspect(session.get_bind()).has_table("permit_hydration")
            if has_hydration:
                rows = (
                    session.query(PermitFilingTable, PermitHydrationTable)
                    .outerjoin(
                        PermitHydrationTable,
                        PermitHydrationTable.filing_id == PermitFilingTable.filing_id,
                    )
                    .filter(PermitFilingTable.city.in_(cities))
                    .all()
                )
            else:
                rows = [
                    (row, None)
                    for row in session.query(PermitFilingTable)
                    .filter(PermitFilingTable.city.in_(cities))
                    .all()
                ]
            return [
                (row.project_id, PermitFiling(
                    filing_id=row.filing_id,
                    source=PermitSourceSystem(row.source),
                    external_permit_number=row.external_permit_number,
                    permit_type_raw=row.permit_type_raw,
                    trade=row.trade,
                    is_building_permit=row.is_building_permit,
                    status=row.verified_closed_status or (hyd.portal_status if hyd else None) or row.status,
                    filed_date=_utc(row.filed_date),
                    raw_street_address=row.raw_street_address,
                    normalized_address_key=row.normalized_address_key,
                    city=row.city,
                    state=row.state,
                    zip_code=row.zip_code,
                    valuation_usd=row.valuation_usd,
                    area_sqft=row.area_sqft,
                    contractor_raw=row.contractor_raw or (hyd.licensed_contractor_name if hyd else None),
                    work_description=row.work_description,
                    project_name=row.project_name,
                    tdlr_parties=row.tdlr_parties,
                    tdlr_schedule=row.tdlr_schedule,
                    parcel_key=row.parcel_key,
                    source_url=row.verified_closed_source_url or (hyd.portal_record_url if hyd else None) or row.source_url,
                    ingested_at=_utc(row.ingested_at),
                ), row.source_state)
                for row, hyd in rows
            ]

    def filings_needing_hydration(
        self,
        cities: set[str],
        *,
        limit: int = 25,
        stale_days: int = 7,
    ) -> list[tuple[str, str, str]]:
        """
        Qualified IN_WINDOW commercial building permits in `cities` that have
        never been hydrated or whose cached hydration is stale/errored.
        Returns [(filing_id, jurisdiction, external_permit_number)], newest first.
        """
        if not cities or limit <= 0:
            return []
        cutoff = datetime.now(timezone.utc) - timedelta(days=stale_days)
        with self._session_factory() as session:
            # Prioritize permits currently backing active trade leads so every
            # polite portal lookup enriches a live lead users actually see.
            active_signal_ids = (
                session.query(ProjectTable.signal_filing_id)
                .join(TradeLeadTable, TradeLeadTable.project_id == ProjectTable.project_id)
                .filter(TradeLeadTable.is_active.is_(True), ProjectTable.signal_filing_id.is_not(None))
                .distinct()
            )
            rows = (
                session.query(
                    PermitFilingTable.filing_id,
                    PermitFilingTable.city,
                    PermitFilingTable.state,
                    PermitFilingTable.external_permit_number,
                )
                .outerjoin(
                    PermitHydrationTable,
                    PermitHydrationTable.filing_id == PermitFilingTable.filing_id,
                )
                .filter(
                    PermitFilingTable.city.in_(cities),
                    PermitFilingTable.is_building_permit.is_(True),
                    PermitFilingTable.source_state == SOURCE_STATE_IN_WINDOW,
                    PermitFilingTable.verified_closed_at.is_(None),
                    or_(
                        PermitHydrationTable.filing_id.is_(None),
                        PermitHydrationTable.last_error.is_not(None),
                        PermitHydrationTable.hydrated_at < cutoff,
                    ),
                )
                .order_by(
                    PermitFilingTable.filing_id.in_(active_signal_ids).desc(),
                    PermitHydrationTable.filing_id.is_(None).desc(),
                    PermitFilingTable.filed_date.desc(),
                )
                .limit(limit)
                .all()
            )
            return [(fid, f"{city}, {state}", num) for fid, city, state, num in rows]

    def save_hydration(self, result: AccelaHydrationResult) -> None:
        """Persist one hydrated permit record and cache its contractor profile if found."""
        now = datetime.now(timezone.utc)
        contractor_id: Optional[str] = None
        with self._session_factory() as session:
            if result.licensed_contractor_name:
                norm = normalize_company_name(result.licensed_contractor_name)
                lic = (result.licensed_contractor_license or "").strip().upper()
                contractor_id = f"{norm}|{lic}" if lic else norm
                session.merge(
                    ContractorTable(
                        contractor_id=contractor_id,
                        company_name=result.licensed_contractor_name,
                        normalized_name=norm,
                        license_number=lic or None,
                        license_type=result.licensed_contractor_role,
                        source=result.portal_family,
                        updated_at=now,
                    )
                )
            session.merge(
                PermitHydrationTable(
                    filing_id=result.filing_id,
                    portal_family=result.portal_family,
                    portal_record_url=result.portal_record_url,
                    portal_status=result.portal_status,
                    licensed_contractor_name=result.licensed_contractor_name,
                    licensed_contractor_role=result.licensed_contractor_role,
                    licensed_contractor_license=result.licensed_contractor_license,
                    applicant_company=result.applicant_company,
                    contractor_id=contractor_id,
                    hydrated_at=now,
                    last_error=result.last_error,
                )
            )
            session.commit()

    def apply_dallas_report_rows(self, rows: list[DallasReportRow]) -> tuple[int, int, int]:
        """
        Bulk-hydrate stored Dallas building permits from a DallasNow Excel report.
        Updates permit_hydration (status, applicant company, direct record URL) and
        backfills missing valuation_usd / parcel_key on permits_and_filings.
        Returns (matched_filings, with_applicant, valuations_backfilled).
        """
        if not rows:
            return 0, 0, 0
        by_num = {r.permit_number: r for r in rows}
        now = datetime.now(timezone.utc)
        matched = 0
        with_app = 0
        val_filled = 0
        with self._session_factory() as session:
            filings = (
                session.query(PermitFilingTable)
                .filter(
                    PermitFilingTable.source == PermitSourceSystem.DALLAS_OPENDATA.value,
                    PermitFilingTable.external_permit_number.in_(list(by_num.keys())),
                )
                .all()
            )
            existing_hyd = {
                h.filing_id: h
                for h in session.query(PermitHydrationTable)
                .filter(PermitHydrationTable.filing_id.in_([f.filing_id for f in filings]))
                .all()
            }
            for f in filings:
                r = by_num.get(f.external_permit_number)
                if r is None:
                    continue
                matched += 1
                if r.applicant_company:
                    with_app += 1
                if f.valuation_usd is None and r.valuation_usd is not None:
                    f.valuation_usd = r.valuation_usd
                    val_filled += 1
                if f.parcel_key is None and r.parcel_key is not None:
                    f.parcel_key = r.parcel_key
                prev = existing_hyd.get(f.filing_id)
                session.merge(
                    PermitHydrationTable(
                        filing_id=f.filing_id,
                        portal_family="DALLASNOW_REPORT",
                        portal_record_url=r.portal_record_url or (prev.portal_record_url if prev else None),
                        portal_status=r.portal_status or (prev.portal_status if prev else None),
                        licensed_contractor_name=prev.licensed_contractor_name if prev else None,
                        licensed_contractor_role=prev.licensed_contractor_role if prev else None,
                        licensed_contractor_license=prev.licensed_contractor_license if prev else None,
                        applicant_company=r.applicant_company or (prev.applicant_company if prev else None),
                        contractor_id=prev.contractor_id if prev else None,
                        hydrated_at=now,
                        last_error=None,
                    )
                )
            session.commit()
        return matched, with_app, val_filled

    def apply_fort_worth_report_rows(self, rows: list[FortWorthReportRow]) -> tuple[int, int, int]:
        """
        Bulk-hydrate stored Fort Worth building permits from Accela's public
        Building Permits PDF report (`reportID=761`).
        Updates permit_hydration (status, licensed contractor name, contractor_id)
        and caches each GC business in `contractors`.
        Returns (matched_filings, with_gc, valuations_backfilled).
        """
        if not rows:
            return 0, 0, 0
        by_num = {r.permit_number: r for r in rows}
        now = datetime.now(timezone.utc)
        matched = 0
        with_gc = 0
        val_filled = 0
        with self._session_factory() as session:
            filings = (
                session.query(PermitFilingTable)
                .filter(
                    PermitFilingTable.source == PermitSourceSystem.CITY_OPEN_DATA.value,
                    PermitFilingTable.city == "Fort Worth",
                    PermitFilingTable.external_permit_number.in_(list(by_num.keys())),
                )
                .all()
            )
            existing_hyd = {
                h.filing_id: h
                for h in session.query(PermitHydrationTable)
                .filter(PermitHydrationTable.filing_id.in_([f.filing_id for f in filings]))
                .all()
            }
            for f in filings:
                r = by_num.get(f.external_permit_number)
                if r is None:
                    continue
                matched += 1
                if f.valuation_usd is None and r.valuation_usd is not None:
                    f.valuation_usd = r.valuation_usd
                    val_filled += 1
                if f.area_sqft is None and r.area_sqft is not None:
                    f.area_sqft = r.area_sqft
                prev = existing_hyd.get(f.filing_id)
                gc_name = r.licensed_contractor_name or (prev.licensed_contractor_name if prev else None)
                contractor_id: Optional[str] = prev.contractor_id if prev else None
                if r.licensed_contractor_name:
                    with_gc += 1
                    norm = normalize_company_name(r.licensed_contractor_name)
                    contractor_id = norm
                    session.merge(
                        ContractorTable(
                            contractor_id=contractor_id,
                            company_name=r.licensed_contractor_name,
                            normalized_name=norm,
                            source="FORTWORTH_REPORT",
                            updated_at=now,
                        )
                    )
                session.merge(
                    PermitHydrationTable(
                        filing_id=f.filing_id,
                        portal_family="FORTWORTH_REPORT",
                        portal_record_url=prev.portal_record_url if prev else None,
                        portal_status=r.portal_status or (prev.portal_status if prev else None),
                        licensed_contractor_name=gc_name,
                        licensed_contractor_role=prev.licensed_contractor_role if prev else None,
                        licensed_contractor_license=prev.licensed_contractor_license if prev else None,
                        applicant_company=prev.applicant_company if prev else None,
                        contractor_id=contractor_id,
                        hydrated_at=now,
                        last_error=None,
                    )
                )
            session.commit()
        return matched, with_gc, val_filled

    def contractors_needing_tdlr_enrichment(self, *, limit: int = 100) -> list[tuple[str, str]]:
        """
        Ensure hydrated applicant companies also have contractor cache rows,
        then return [(contractor_id, company_name)] not yet checked against TDLR.
        """
        now = datetime.now(timezone.utc)
        with self._session_factory() as session:
            # Promote hydrated applicant companies and TDLR design firms into the contractors cache if absent.
            app_names = [
                row[0]
                for row in session.query(PermitHydrationTable.applicant_company)
                .filter(PermitHydrationTable.applicant_company.is_not(None))
                .distinct()
                .all()
            ]
            raw_gc_names = [
                row[0]
                for row in session.query(PermitFilingTable.contractor_raw)
                .filter(PermitFilingTable.contractor_raw.is_not(None))
                .distinct()
                .all()
            ]
            tdlr_firms: list[str] = []
            for (parties,) in (
                session.query(PermitFilingTable.tdlr_parties)
                .filter(PermitFilingTable.tdlr_parties.is_not(None))
                .all()
            ):
                if isinstance(parties, dict):
                    firm = (parties.get("design_firm") or "").strip()
                    if firm:
                        tdlr_firms.append(firm)
            existing_norms = {
                row[0] for row in session.query(ContractorTable.normalized_name).all()
            }
            added = False
            for name, src in (
                [(n, "HYDRATED_APPLICANT") for n in app_names]
                + [(n, "PERMIT_CONTRACTOR") for n in raw_gc_names]
                + [(n, "TDLR_DESIGN_FIRM") for n in tdlr_firms]
            ):
                norm = normalize_company_name(name)
                if norm and norm not in existing_norms:
                    existing_norms.add(norm)
                    session.merge(
                        ContractorTable(
                            contractor_id=norm,
                            company_name=name,
                            normalized_name=norm,
                            source=src,
                            updated_at=now,
                        )
                    )
                    added = True
            if added:
                session.commit()

            rows = (
                session.query(ContractorTable.contractor_id, ContractorTable.company_name)
                .filter(ContractorTable.tdlr_enriched_at.is_(None))
                .order_by(ContractorTable.updated_at.desc())
                .limit(limit)
                .all()
            )
            return [(cid, cname) for cid, cname in rows]

    def save_contractor_tdlr_enrichment(
        self,
        contractor_id: str,
        *,
        business_phone: Optional[str],
        tdlr_license_number: Optional[str],
        tdlr_license_type: Optional[str],
    ) -> None:
        now = datetime.now(timezone.utc)
        with self._session_factory() as session:
            row = session.get(ContractorTable, contractor_id)
            if row is not None:
                if business_phone:
                    row.business_phone = business_phone
                if tdlr_license_number:
                    row.tdlr_license_number = tdlr_license_number
                if tdlr_license_type:
                    row.tdlr_license_type = tdlr_license_type
                row.tdlr_enriched_at = now
                row.updated_at = now
                session.commit()

    def _high_value_contractor_norms(
        self,
        session,
        *,
        min_valuation_usd: float = 250_000.0,
        min_area_sqft: float = 5_000.0,
    ) -> set[str]:
        """
        Cost guardrail: return normalized company names linked to at least one
        active/stored project with valuation >= $250K or area >= 5,000 sq ft.
        Prevents paid Google Places / Hunter / Apollo calls on small jobs.
        """
        from sqlalchemy import text as sa_text

        rows = session.execute(
            sa_text(
                """
                SELECT DISTINCT norm FROM (
                    SELECT btrim(regexp_replace(lower(h.licensed_contractor_name), '[^a-z0-9]+', ' ', 'g')) AS norm
                      FROM permit_hydration h
                      JOIN permits_and_filings f ON f.filing_id = h.filing_id
                      JOIN projects p ON p.project_id = f.project_id
                     WHERE h.licensed_contractor_name IS NOT NULL
                       AND (coalesce(p.latest_valuation_usd, 0) >= :min_val OR coalesce(p.latest_area_sqft, 0) >= :min_sqft)
                    UNION
                    SELECT btrim(regexp_replace(lower(h.applicant_company), '[^a-z0-9]+', ' ', 'g')) AS norm
                      FROM permit_hydration h
                      JOIN permits_and_filings f ON f.filing_id = h.filing_id
                      JOIN projects p ON p.project_id = f.project_id
                     WHERE h.applicant_company IS NOT NULL
                       AND (coalesce(p.latest_valuation_usd, 0) >= :min_val OR coalesce(p.latest_area_sqft, 0) >= :min_sqft)
                    UNION
                    SELECT btrim(regexp_replace(lower(f.contractor_raw), '[^a-z0-9]+', ' ', 'g')) AS norm
                      FROM permits_and_filings f
                      JOIN projects p ON p.project_id = f.project_id
                     WHERE f.contractor_raw IS NOT NULL
                       AND (coalesce(p.latest_valuation_usd, 0) >= :min_val OR coalesce(p.latest_area_sqft, 0) >= :min_sqft)
                    UNION
                    SELECT btrim(regexp_replace(lower(f.tdlr_parties ->> 'design_firm'), '[^a-z0-9]+', ' ', 'g')) AS norm
                      FROM permits_and_filings f
                      JOIN projects p ON p.project_id = f.project_id
                     WHERE f.tdlr_parties IS NOT NULL
                       AND (f.tdlr_parties ->> 'design_firm') IS NOT NULL
                       AND (coalesce(p.latest_valuation_usd, 0) >= :min_val OR coalesce(p.latest_area_sqft, 0) >= :min_sqft)
                ) qualified
                WHERE norm IS NOT NULL AND norm <> ''
                """
            ),
            {"min_val": min_valuation_usd, "min_sqft": min_area_sqft},
        ).all()
        return {r[0] for r in rows if r[0]}

    def _active_lead_contractor_norms(self, session) -> set[str]:
        """
        Return normalized company names that appear on at least one ACTIVE trade
        lead (via any contact path the app surfaces: licensed GC, applicant
        company, raw permit contractor, or TDLR design firm).

        These are the contacts a paying customer actually sees, so they qualify
        for enrichment regardless of published valuation — the lead-builder has
        already judged the project relevant, and many real commercial jobs carry
        no public valuation/area to pass the dollar guardrail.
        """
        from sqlalchemy import text as sa_text

        rows = session.execute(
            sa_text(
                """
                SELECT DISTINCT btrim(regexp_replace(lower(nm.name), '[^a-z0-9]+', ' ', 'g')) AS norm
                FROM (
                    SELECT h.licensed_contractor_name AS name
                      FROM trade_leads tl
                      JOIN projects p ON p.project_id = tl.project_id
                      JOIN permits_and_filings sf ON sf.filing_id = p.signal_filing_id
                      JOIN permit_hydration h ON h.filing_id = sf.filing_id
                     WHERE tl.is_active = TRUE AND h.licensed_contractor_name IS NOT NULL
                    UNION ALL
                    SELECT h.applicant_company
                      FROM trade_leads tl
                      JOIN projects p ON p.project_id = tl.project_id
                      JOIN permits_and_filings sf ON sf.filing_id = p.signal_filing_id
                      JOIN permit_hydration h ON h.filing_id = sf.filing_id
                     WHERE tl.is_active = TRUE AND h.applicant_company IS NOT NULL
                    UNION ALL
                    SELECT sf.contractor_raw
                      FROM trade_leads tl
                      JOIN projects p ON p.project_id = tl.project_id
                      JOIN permits_and_filings sf ON sf.filing_id = p.signal_filing_id
                     WHERE tl.is_active = TRUE AND sf.contractor_raw IS NOT NULL
                    UNION ALL
                    SELECT sf.tdlr_parties ->> 'design_firm'
                      FROM trade_leads tl
                      JOIN projects p ON p.project_id = tl.project_id
                      JOIN permits_and_filings sf ON sf.filing_id = p.signal_filing_id
                     WHERE tl.is_active = TRUE AND (sf.tdlr_parties ->> 'design_firm') IS NOT NULL
                ) nm
                WHERE nm.name IS NOT NULL
                """
            )
        ).all()
        return {r[0] for r in rows if r[0]}

    def contractors_needing_places_enrichment(
        self,
        *,
        limit: int = 100,
        stale_days: int = 30,
        min_valuation_usd: float = 250_000.0,
        min_area_sqft: float = 5_000.0,
    ) -> list[tuple[str, str]]:
        """
        Cached companies linked to a >= $250K or >= 5,000 sq ft project that
        have not yet been checked via Google Places (or older than `stale_days`).
        """
        from sqlalchemy import case, literal

        cutoff = datetime.now(timezone.utc) - timedelta(days=stale_days)
        source_rank = case(
            (ContractorTable.source.notin_(("HYDRATED_APPLICANT", "TDLR_DESIGN_FIRM")), 0),
            (ContractorTable.source == "HYDRATED_APPLICANT", 1),
            else_=2,
        )
        with self._session_factory() as session:
            high_value = self._high_value_contractor_norms(
                session, min_valuation_usd=min_valuation_usd, min_area_sqft=min_area_sqft
            )
            active_lead = self._active_lead_contractor_norms(session)
            qualified = high_value | active_lead
            if not qualified:
                return []
            # Contractors on an active lead (what paying users see) go first; the
            # per-run `limit` is unchanged, so this redirects the existing budget
            # rather than increasing per-run cost.
            lead_rank = case(
                (ContractorTable.normalized_name.in_(active_lead), 0),
                else_=1,
            ) if active_lead else literal(1)
            rows = (
                session.query(ContractorTable.contractor_id, ContractorTable.company_name)
                .filter(
                    ContractorTable.normalized_name.in_(qualified),
                    or_(
                        ContractorTable.places_enriched_at.is_(None),
                        ContractorTable.places_enriched_at < cutoff,
                    ),
                )
                .order_by(
                    lead_rank.asc(),
                    source_rank.asc(),
                    ContractorTable.business_phone.is_(None).desc(),
                    ContractorTable.places_enriched_at.is_(None).desc(),
                    ContractorTable.updated_at.desc(),
                )
                .limit(limit)
                .all()
            )
            return [(cid, cname) for cid, cname in rows]

    def save_contractor_places_enrichment(
        self,
        contractor_id: str,
        *,
        place_id: Optional[str],
        business_phone: Optional[str],
        business_website: Optional[str],
    ) -> None:
        now = datetime.now(timezone.utc)
        with self._session_factory() as session:
            row = session.get(ContractorTable, contractor_id)
            if row is not None:
                if place_id:
                    row.google_place_id = place_id
                if business_phone and not row.business_phone:
                    row.business_phone = business_phone
                if business_website:
                    row.business_website = business_website
                row.places_enriched_at = now
                row.updated_at = now
                session.commit()

    def contractors_needing_bid_desk_enrichment(
        self,
        *,
        limit: int = 100,
        stale_days: int = 30,
        min_valuation_usd: float = 250_000.0,
        min_area_sqft: float = 5_000.0,
    ) -> list[tuple[str, str, str]]:
        """
        Cached companies linked to a >= $250K or >= 5,000 sq ft project that
        have a verified `business_website` and need bid-desk / estimator
        enrichment.
        """
        from sqlalchemy import case, literal

        cutoff = datetime.now(timezone.utc) - timedelta(days=stale_days)
        source_rank = case(
            (ContractorTable.source.notin_(("HYDRATED_APPLICANT", "TDLR_DESIGN_FIRM")), 0),
            (ContractorTable.source == "HYDRATED_APPLICANT", 1),
            else_=2,
        )
        with self._session_factory() as session:
            high_value = self._high_value_contractor_norms(
                session, min_valuation_usd=min_valuation_usd, min_area_sqft=min_area_sqft
            )
            active_lead = self._active_lead_contractor_norms(session)
            qualified = high_value | active_lead
            if not qualified:
                return []
            # Website bid-desk scraping has no per-call API cost, so widening to
            # active-lead contractors is pure upside; still process them first.
            lead_rank = case(
                (ContractorTable.normalized_name.in_(active_lead), 0),
                else_=1,
            ) if active_lead else literal(1)
            rows = (
                session.query(
                    ContractorTable.contractor_id,
                    ContractorTable.company_name,
                    ContractorTable.business_website,
                )
                .filter(
                    ContractorTable.normalized_name.in_(qualified),
                    ContractorTable.business_website.is_not(None),
                    or_(
                        ContractorTable.bid_desk_enriched_at.is_(None),
                        ContractorTable.bid_desk_enriched_at < cutoff,
                    ),
                )
                .order_by(
                    lead_rank.asc(),
                    source_rank.asc(),
                    ContractorTable.estimating_email.is_(None).desc(),
                    ContractorTable.bid_desk_enriched_at.is_(None).desc(),
                    ContractorTable.updated_at.desc(),
                )
                .limit(limit)
                .all()
            )
            return [(cid, cname, web) for cid, cname, web in rows if web]

    def save_contractor_bid_desk_enrichment(
        self,
        contractor_id: str,
        *,
        estimating_email: Optional[str],
        estimating_phone: Optional[str],
        estimator_name: Optional[str],
        estimator_title: Optional[str],
        bid_portal_url: Optional[str],
        bid_desk_source: Optional[str],
    ) -> None:
        now = datetime.now(timezone.utc)
        with self._session_factory() as session:
            row = session.get(ContractorTable, contractor_id)
            if row is not None:
                if estimating_email:
                    row.estimating_email = estimating_email
                if estimating_phone:
                    row.estimating_phone = estimating_phone
                if estimator_name:
                    row.estimator_name = estimator_name
                if estimator_title:
                    row.estimator_title = estimator_title
                if bid_portal_url:
                    row.bid_portal_url = bid_portal_url
                if bid_desk_source:
                    row.bid_desk_source = bid_desk_source
                row.bid_desk_enriched_at = now
                row.updated_at = now
                session.commit()

    def tracked_project_ids(self) -> set[str]:
        """
        Projects some company has Saved or is working (Contacted/Bidding).
        The ingestion role can't read tenant data, so Postgres answers through
        municipal_tracked_project_ids(), which returns project ids only.
        """
        with self._session_factory() as session:
            if session.get_bind().dialect.name == "postgresql":
                sql = "SELECT project_id FROM municipal_tracked_project_ids()"
            elif inspect(session.get_bind()).has_table("tenant_project_status"):
                sql = "SELECT DISTINCT project_id FROM tenant_project_status WHERE status IN ('SAVED','CONTACTED','BIDDING')"
            else:
                return set()
            return {row[0] for row in session.execute(text(sql))}

    def upsert_tenant(
        self,
        name: str,
        user_id: str,
        trades: list[str],
        zip_codes: Optional[list[str]] = None,
        min_priority: int = 0,
    ) -> UUID:
        """Create or update a tenant, its member, and its lead subscription by tenant name."""
        if not name.strip() or not user_id.strip():
            raise ValueError("tenant name and user_id must not be empty")
        if not trades:
            raise ValueError("at least one trade is required")
        if not 0 <= min_priority <= 100:
            raise ValueError("min_priority must be between 0 and 100")

        now = datetime.now(timezone.utc)
        with self._session_factory() as session:
            tenant = session.query(TenantTable).filter(TenantTable.name == name).one_or_none()
            if tenant is None:
                # Created by internal ops (comped/pilot accounts): active, no trial clock.
                tenant = TenantTable(name=name, created_at=now, plan_status="ACTIVE")
                session.add(tenant)
                session.flush()

            membership = session.get(TenantMembershipTable, (tenant.tenant_id, user_id))
            if membership is None:
                session.add(
                    TenantMembershipTable(
                        tenant_id=tenant.tenant_id, external_user_id=user_id, created_at=now
                    )
                )

            subscription = session.get(TenantSubscriptionTable, tenant.tenant_id)
            if subscription is None:
                subscription = TenantSubscriptionTable(tenant_id=tenant.tenant_id, created_at=now)
                session.add(subscription)
            subscription.trades = json.dumps(sorted(set(trades)))
            subscription.zip_codes = json.dumps(sorted(set(zip_codes))) if zip_codes else None
            subscription.min_priority = min_priority
            subscription.is_active = True
            subscription.updated_at = now

            tenant_id = tenant.tenant_id
            session.commit()
            return tenant_id

    def assign_leads_to_tenants(self) -> dict[UUID, int]:
        """
        Sync tenant_trade_leads with each active subscription: link every
        active lead that matches (trade, optional ZIP list, min priority) and
        unlink active leads that no longer match. Returns tenant_id -> number
        of active leads assigned.
        """
        with self._session_factory() as session:
            leads = (
                session.query(
                    TradeLeadTable.lead_id,
                    TradeLeadTable.trade,
                    TradeLeadTable.priority_score,
                    ProjectTable.zip_code,
                    ProjectTable.jurisdiction,
                )
                .join(ProjectTable)
                .filter(TradeLeadTable.is_active.is_(True))
                .all()
            )
            subscriptions = (
                session.query(TenantSubscriptionTable)
                .filter(TenantSubscriptionTable.is_active.is_(True))
                .all()
            )

            now = datetime.now(timezone.utc)
            assigned: dict[UUID, int] = {}
            for subscription in subscriptions:
                trades = set(json.loads(subscription.trades))
                zips = set(json.loads(subscription.zip_codes)) if subscription.zip_codes else None
                cities = set(json.loads(subscription.jurisdictions)) if subscription.jurisdictions else None
                desired = {
                    lead.lead_id
                    for lead in leads
                    if lead.trade in trades
                    and lead.priority_score >= subscription.min_priority
                    and (zips is None or lead.zip_code in zips)
                    and (cities is None or lead.jurisdiction in cities)
                }
                existing = {
                    lead_id
                    for (lead_id,) in session.query(TenantTradeLeadTable.lead_id)
                    .join(TradeLeadTable)
                    .filter(
                        TenantTradeLeadTable.tenant_id == subscription.tenant_id,
                        TradeLeadTable.is_active.is_(True),
                    )
                }

                stale = existing - desired
                if stale:
                    session.query(TenantTradeLeadTable).filter(
                        TenantTradeLeadTable.tenant_id == subscription.tenant_id,
                        TenantTradeLeadTable.lead_id.in_(stale),
                    ).delete(synchronize_session=False)

                new = sorted(desired - existing)
                if new:
                    session.execute(
                        insert(TenantTradeLeadTable),
                        [
                            {"tenant_id": subscription.tenant_id, "lead_id": lead_id, "created_at": now}
                            for lead_id in new
                        ],
                    )
                assigned[subscription.tenant_id] = len(desired)

            session.commit()
            return assigned

    def upsert_coverage(self, areas: list[dict], ingested_at: Optional[datetime] = None) -> None:
        """Record the cities we cover ({jurisdiction, display_name, metro}) and when they last updated."""
        now = datetime.now(timezone.utc)
        with self._session_factory() as session:
            for area in areas:
                row = session.get(CoverageAreaTable, area["jurisdiction"])
                if row is None:
                    row = CoverageAreaTable(jurisdiction=area["jurisdiction"])
                    session.add(row)
                row.display_name = area["display_name"]
                row.metro = area["metro"]
                row.verifies_trade_permits = area.get("verifies_trade_permits", True)
                row.is_live = True
                row.updated_at = now
                if ingested_at is not None:
                    row.last_ingested_at = ingested_at
            session.commit()

    def recompute_trade_timing(self, min_samples: int = 20) -> dict[tuple[str, str], tuple[float, float, int]]:
        """
        Per city and trade, days from the first base building permit at an
        address to that trade's first permit on or after it. Stored only where
        at least `min_samples` jobs exist, so small cities never show a
        number based on a handful of cases.
        """
        with self._session_factory() as session:
            status = func.coalesce(PermitFilingTable.verified_closed_status, PermitFilingTable.status)
            rows = (
                session.query(
                    ProjectTable.jurisdiction,
                    PermitFilingTable.project_id,
                    PermitFilingTable.trade,
                    PermitFilingTable.is_building_permit,
                    PermitFilingTable.filed_date,
                )
                .join(ProjectTable, ProjectTable.project_id == PermitFilingTable.project_id)
                .filter(
                    PermitFilingTable.filed_date.is_not(None),
                    # A voided permit and its refiling would otherwise stretch the measured gap.
                    or_(
                        status.is_(None),
                        func.lower(func.trim(status)).not_in(CANCELLED_STATUSES),
                    ),
                )
                .all()
            )
            timings = compute_trade_timing(rows, min_samples)
            now = datetime.now(timezone.utc)
            for (jurisdiction, trade), (median, p75, n) in timings.items():
                session.merge(
                    TradePermitTimingTable(
                        jurisdiction=jurisdiction, trade=trade, median_days=median,
                        p75_days=p75, sample_size=n, computed_at=now,
                    )
                )
            session.commit()
            return timings

    def projects_needing_geocode(self, limit: int = 5000) -> list[AddressInput]:
        """Projects with active leads that have never been sent to the geocoder."""
        with self._session_factory() as session:
            rows = (
                session.query(ProjectTable)
                .join(TradeLeadTable, TradeLeadTable.project_id == ProjectTable.project_id)
                .filter(TradeLeadTable.is_active.is_(True), ProjectTable.geocoded_at.is_(None))
                .distinct()
                .limit(limit)
                .all()
            )
            return [
                AddressInput(
                    key=row.project_id,
                    street=row.normalized_address_key,
                    city=row.jurisdiction.split(",")[0].strip(),
                    state="TX",
                    zip_code=row.zip_code,
                )
                for row in rows
            ]

    def save_geocodes(self, results: dict[str, Optional[tuple[float, float]]]) -> int:
        """Store coordinates; unmatched addresses are marked attempted so they are not retried daily."""
        now = datetime.now(timezone.utc)
        with self._session_factory() as session:
            for project_id, coords in results.items():
                session.query(ProjectTable).filter(ProjectTable.project_id == project_id).update(
                    {
                        ProjectTable.latitude: coords[0] if coords else None,
                        ProjectTable.longitude: coords[1] if coords else None,
                        ProjectTable.geocoded_at: now,
                    },
                    synchronize_session=False,
                )
            session.commit()
        return sum(1 for coords in results.values() if coords)

    def tdlr_detail_cache(self) -> dict[str, dict]:
        """Previously ingested TDLR registration details, keyed by TABS project number."""
        with self._session_factory() as session:
            rows = (
                session.query(PermitFilingTable)
                .filter(PermitFilingTable.source == PermitSourceSystem.TDLR_TABS.value)
                .all()
            )
            return {
                row.external_permit_number: {
                    "street": row.raw_street_address,
                    "city": row.city,
                    "state": row.state,
                    "zip_code": row.zip_code,
                    "area_sqft": row.area_sqft,
                    "description": row.work_description,
                    "tdlr_parties": row.tdlr_parties,
                    "tdlr_schedule": row.tdlr_schedule,
                }
                # Null denotes a pre-enrichment record; refresh it once when it next appears.
                for row in rows
                if row.tdlr_parties is not None and row.tdlr_schedule is not None
            }

    def query_active_leads(
        self,
        trade: Optional[str] = None,
        min_priority: int = 0,
    ) -> list[TradeLeadTable]:
        with self._session_factory() as session:
            query = session.query(TradeLeadTable).filter(
                TradeLeadTable.is_active.is_(True),
                TradeLeadTable.priority_score >= min_priority,
            )
            if trade is not None:
                query = query.filter(TradeLeadTable.trade == trade)
            return query.order_by(TradeLeadTable.priority_score.desc()).all()

    def query_active_leads_for_tenant(
        self,
        tenant_id: UUID,
        authenticated_user_id: str,
        trade: Optional[str] = None,
        min_priority: int = 0,
    ) -> list[TradeLeadTable]:
        """Query a tenant's leads using a verified identity and the RLS app role."""
        if not authenticated_user_id.strip():
            raise ValueError("authenticated_user_id must not be empty")

        with self._session_factory() as session, session.begin():
            if session.get_bind().dialect.name != "postgresql":
                raise RuntimeError("Tenant-scoped lead queries require PostgreSQL RLS.")
            session.execute(
                text("SELECT set_config('app.current_user_id', :user_id, TRUE)"),
                {"user_id": authenticated_user_id},
            )
            query = (
                session.query(TradeLeadTable)
                .join(
                    TenantTradeLeadTable,
                    TenantTradeLeadTable.lead_id == TradeLeadTable.lead_id,
                )
                .filter(
                    TenantTradeLeadTable.tenant_id == tenant_id,
                    TradeLeadTable.is_active.is_(True),
                    TradeLeadTable.priority_score >= min_priority,
                )
            )
            if trade is not None:
                query = query.filter(TradeLeadTable.trade == trade)
            return query.order_by(TradeLeadTable.priority_score.desc()).all()
