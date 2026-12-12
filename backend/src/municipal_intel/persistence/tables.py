"""SQLAlchemy ORM tables for persistence; never imported by domain/ or engine/."""

import uuid
from datetime import datetime

from sqlalchemy import JSON, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship
from sqlalchemy.types import Uuid


class Base(DeclarativeBase):
    pass


class TenantTable(Base):
    __tablename__ = "tenants"

    tenant_id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String, unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # TRIALING (needs trial_ends_at in the future), ACTIVE, PAST_DUE or CANCELED; see migration 0005.
    plan_status: Mapped[str] = mapped_column(String, default="TRIALING")
    trial_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    memberships: Mapped[list["TenantMembershipTable"]] = relationship(back_populates="tenant")
    lead_links: Mapped[list["TenantTradeLeadTable"]] = relationship(back_populates="tenant")


class TenantMembershipTable(Base):
    __tablename__ = "tenant_memberships"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.tenant_id", ondelete="CASCADE"), primary_key=True
    )
    external_user_id: Mapped[str] = mapped_column(String, primary_key=True)
    role: Mapped[str] = mapped_column(String, default="member")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    tenant: Mapped["TenantTable"] = relationship(back_populates="memberships")


class TenantSubscriptionTable(Base):
    """Which leads a tenant receives; applied by MetroRepository.assign_leads_to_tenants()."""

    __tablename__ = "tenant_subscriptions"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.tenant_id", ondelete="CASCADE"), primary_key=True
    )
    trades: Mapped[str] = mapped_column(Text, default="[]")  # JSON-encoded list[str]
    zip_codes: Mapped[str | None] = mapped_column(Text, nullable=True)  # JSON list; NULL = all
    jurisdictions: Mapped[str | None] = mapped_column(Text, nullable=True)  # JSON list; NULL = all cities
    min_priority: Mapped[int] = mapped_column(Integer, default=0)
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ProjectTable(Base):
    __tablename__ = "projects"

    project_id: Mapped[str] = mapped_column(String, primary_key=True)
    canonical_address: Mapped[str] = mapped_column(Text)
    normalized_address_key: Mapped[str] = mapped_column(String, index=True)
    jurisdiction: Mapped[str] = mapped_column(String, index=True)
    metro_quadrant: Mapped[str | None] = mapped_column(String, nullable=True, index=True)
    zip_code: Mapped[str | None] = mapped_column(String, nullable=True, index=True)
    latitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    longitude: Mapped[float | None] = mapped_column(Float, nullable=True)
    geocoded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    latest_valuation_usd: Mapped[float | None] = mapped_column(Float, nullable=True)
    latest_area_sqft: Mapped[float | None] = mapped_column(Float, nullable=True)
    contractor_raw: Mapped[str | None] = mapped_column(Text, nullable=True)

    building_permit_filed_date: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    signal_filing_id: Mapped[str | None] = mapped_column(String, nullable=True)
    signal_check: Mapped[str | None] = mapped_column(String, nullable=True)
    other_building_permits: Mapped[int] = mapped_column(Integer, default=0)
    size_band: Mapped[str | None] = mapped_column(String, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    permit_filings: Mapped[list["PermitFilingTable"]] = relationship(back_populates="project")
    trade_leads: Mapped[list["TradeLeadTable"]] = relationship(back_populates="project")


class PermitFilingTable(Base):
    __tablename__ = "permits_and_filings"

    filing_id: Mapped[str] = mapped_column(String, primary_key=True)
    project_id: Mapped[str | None] = mapped_column(ForeignKey("projects.project_id"), nullable=True, index=True)

    source: Mapped[str] = mapped_column(String, index=True)
    external_permit_number: Mapped[str] = mapped_column(String)

    permit_type_raw: Mapped[str] = mapped_column(Text)
    trade: Mapped[str | None] = mapped_column(String, nullable=True, index=True)
    is_building_permit: Mapped[bool] = mapped_column(default=False)

    status: Mapped[str | None] = mapped_column(String, nullable=True)
    verified_closed_status: Mapped[str | None] = mapped_column(String, nullable=True)
    verified_closed_source_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    verified_closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    filed_date: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )

    raw_street_address: Mapped[str] = mapped_column(Text)
    normalized_address_key: Mapped[str] = mapped_column(String, index=True)
    city: Mapped[str] = mapped_column(String)
    state: Mapped[str] = mapped_column(String, default="TX")
    zip_code: Mapped[str | None] = mapped_column(String, nullable=True, index=True)

    valuation_usd: Mapped[float | None] = mapped_column(Float, nullable=True)
    area_sqft: Mapped[float | None] = mapped_column(Float, nullable=True)
    contractor_raw: Mapped[str | None] = mapped_column(Text, nullable=True)
    work_description: Mapped[str | None] = mapped_column(Text, nullable=True)
    project_name: Mapped[str | None] = mapped_column(Text, nullable=True)

    source_url: Mapped[str] = mapped_column(Text)
    tdlr_parties: Mapped[dict[str, str] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    tdlr_schedule: Mapped[dict[str, str] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    parcel_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    # IN_WINDOW / RECHECKED: returned by its source's latest successful fetch; NULL: not returned (or never fetched).
    source_state: Mapped[str | None] = mapped_column(String, nullable=True)
    ingested_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    project: Mapped["ProjectTable | None"] = relationship(back_populates="permit_filings")


class TradeLeadTable(Base):
    __tablename__ = "trade_leads"

    lead_id: Mapped[str] = mapped_column(String, primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.project_id"), index=True)
    trade: Mapped[str] = mapped_column(String, index=True)
    lead_stage: Mapped[str] = mapped_column(String, default="MISSING_TRADE_PERMIT")
    priority_score: Mapped[int] = mapped_column(Integer)
    missing_permit_types: Mapped[str] = mapped_column(Text, default="")  # JSON-encoded list[str]
    days_since_building_permit: Mapped[int | None] = mapped_column(Integer, nullable=True)

    estimated_scope_summary: Mapped[str] = mapped_column(Text, default="")
    source_filing_ids: Mapped[str] = mapped_column(Text, default="")  # JSON-encoded list[str]
    same_parcel_permit: Mapped[dict[str, str] | None] = mapped_column(JSON(none_as_null=True), nullable=True)

    is_active: Mapped[bool] = mapped_column(default=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    project: Mapped["ProjectTable"] = relationship(back_populates="trade_leads")
    tenant_links: Mapped[list["TenantTradeLeadTable"]] = relationship(back_populates="lead")


Index("ix_trade_leads_active_trade", TradeLeadTable.is_active, TradeLeadTable.trade)


class TenantTradeLeadTable(Base):
    __tablename__ = "tenant_trade_leads"

    tenant_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("tenants.tenant_id", ondelete="CASCADE"), primary_key=True
    )
    lead_id: Mapped[str] = mapped_column(
        ForeignKey("trade_leads.lead_id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    tenant: Mapped["TenantTable"] = relationship(back_populates="lead_links")
    lead: Mapped["TradeLeadTable"] = relationship(back_populates="tenant_links")


class CoverageAreaTable(Base):
    """A city we ingest (migration 0007); maintained from configs/cities/*.yaml."""

    __tablename__ = "coverage_areas"

    jurisdiction: Mapped[str] = mapped_column(String, primary_key=True)
    display_name: Mapped[str] = mapped_column(String)
    metro: Mapped[str] = mapped_column(String)
    is_live: Mapped[bool] = mapped_column(default=True)
    verifies_trade_permits: Mapped[bool] = mapped_column(default=True)
    last_ingested_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class TradePermitTimingTable(Base):
    """Measured days from base building permit to a trade's first permit, per city."""

    __tablename__ = "trade_permit_timing"

    jurisdiction: Mapped[str] = mapped_column(String, primary_key=True)
    trade: Mapped[str] = mapped_column(String, primary_key=True)
    median_days: Mapped[float] = mapped_column(Float)
    p75_days: Mapped[float] = mapped_column(Float)
    sample_size: Mapped[int] = mapped_column(Integer)
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

class SourceFetchStatusTable(Base):
    """Last fetch attempt/success per configured source (migration 0014); written by the fetch stage."""

    __tablename__ = "source_fetch_status"

    source_id: Mapped[str] = mapped_column(String, primary_key=True)
    last_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_success_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_rows: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)


class ContractorTable(Base):
    """Cached normalized contractor business profile (migration 0017); no personal contact PII."""

    __tablename__ = "contractors"

    contractor_id: Mapped[str] = mapped_column(String, primary_key=True)
    company_name: Mapped[str] = mapped_column(Text)
    normalized_name: Mapped[str] = mapped_column(String, index=True)
    license_number: Mapped[str | None] = mapped_column(String, nullable=True)
    license_type: Mapped[str | None] = mapped_column(String, nullable=True)
    business_phone: Mapped[str | None] = mapped_column(String, nullable=True)
    business_website: Mapped[str | None] = mapped_column(Text, nullable=True)
    tdlr_license_number: Mapped[str | None] = mapped_column(String, nullable=True)
    tdlr_license_type: Mapped[str | None] = mapped_column(String, nullable=True)
    tdlr_enriched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    google_place_id: Mapped[str | None] = mapped_column(String, nullable=True)
    places_enriched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    estimating_email: Mapped[str | None] = mapped_column(Text, nullable=True)
    estimating_phone: Mapped[str | None] = mapped_column(String, nullable=True)
    estimator_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    estimator_title: Mapped[str | None] = mapped_column(Text, nullable=True)
    bid_portal_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    bid_desk_source: Mapped[str | None] = mapped_column(String, nullable=True)
    bid_desk_enriched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    source: Mapped[str] = mapped_column(String)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PermitHydrationTable(Base):
    """Cached official portal details for qualified commercial permits (migration 0017)."""

    __tablename__ = "permit_hydration"

    filing_id: Mapped[str] = mapped_column(
        String, ForeignKey("permits_and_filings.filing_id", ondelete="CASCADE"), primary_key=True
    )
    portal_family: Mapped[str] = mapped_column(String)
    portal_record_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    portal_status: Mapped[str | None] = mapped_column(String, nullable=True)
    licensed_contractor_name: Mapped[str | None] = mapped_column(Text, nullable=True)
    licensed_contractor_role: Mapped[str | None] = mapped_column(String, nullable=True)
    licensed_contractor_license: Mapped[str | None] = mapped_column(String, nullable=True)
    applicant_company: Mapped[str | None] = mapped_column(Text, nullable=True)
    contractor_id: Mapped[str | None] = mapped_column(
        String, ForeignKey("contractors.contractor_id", ondelete="SET NULL"), nullable=True
    )
    hydrated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
