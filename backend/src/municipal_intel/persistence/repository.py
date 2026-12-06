"""
Data access layer for the metro permit pipeline. Converts between domain
Pydantic models (Project, PermitFiling, TradeLead) and the SQLAlchemy ORM
tables in persistence/tables.py.
"""

import json
from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from sqlalchemy import insert, text
from sqlalchemy.dialects.postgresql import insert as postgresql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session, sessionmaker

from municipal_intel.adapters.geocoding.census import AddressInput
from municipal_intel.domain.models import PermitFiling, PermitSourceSystem, Project, TradeLead
from municipal_intel.persistence.tables import (
    PermitFilingTable,
    ProjectTable,
    TenantMembershipTable,
    TenantSubscriptionTable,
    TenantTable,
    TenantTradeLeadTable,
    TradeLeadTable,
)

_UPSERT_CHUNK_SIZE = 500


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
        Persist one run of engine.permit_joiner.join_permits_into_projects()
        output. Upserts by primary key so re-running an ingestion for the
        same window is idempotent.
        """
        filing_id_to_project_id = {
            filing_id: project.project_id for project in projects for filing_id in project.filing_ids
        }
        filings_by_id = {f.filing_id: f for f in filings}
        active_lead_ids = {lead.lead_id for lead in trade_leads}
        jurisdictions = {project.jurisdiction for project in projects}

        with self._session_factory() as session:
            if jurisdictions:
                existing_leads = (
                    session.query(TradeLeadTable)
                    .join(ProjectTable)
                    .filter(
                        ProjectTable.jurisdiction.in_(jurisdictions),
                        TradeLeadTable.is_active.is_(True),
                    )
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
                        "created_at": project.created_at,
                        "updated_at": project.updated_at,
                    }
                    for project in projects
                ],
            )

            _bulk_upsert(
                session,
                PermitFilingTable,
                "filing_id",
                [
                    {
                        "filing_id": filing.filing_id,
                        "project_id": project_id,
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
                        "source_url": filing.source_url,
                        "ingested_at": filing.ingested_at,
                    }
                    for filing_id, project_id in filing_id_to_project_id.items()
                    if (filing := filings_by_id.get(filing_id)) is not None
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
                        "is_active": lead.is_active,
                        "created_at": lead.created_at,
                        "updated_at": lead.updated_at,
                    }
                    for lead in trade_leads
                ],
            )

            session.commit()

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
                desired = {
                    lead.lead_id
                    for lead in leads
                    if lead.trade in trades
                    and lead.priority_score >= subscription.min_priority
                    and (zips is None or lead.zip_code in zips)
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
                }
                for row in rows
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
