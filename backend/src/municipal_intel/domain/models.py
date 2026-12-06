"""
Domain models for municipal intelligence extraction.

These are core business entities with ZERO external dependencies.
Pydantic v2 for strict validation.
"""

from datetime import datetime
from enum import Enum
from typing import Optional

from pydantic import BaseModel, Field


class ProjectStage(str, Enum):
    """Lifecycle stage of a commercial development project."""
    PRE_PERMIT_ZONING = "PRE_PERMIT_ZONING"
    PLAT_SITE_PLAN = "PLAT_SITE_PLAN"
    PERMIT_FILED = "PERMIT_FILED"
    PERMIT_APPROVED = "PERMIT_APPROVED"
    REGULATORY_RULE_CHANGE = "REGULATORY_RULE_CHANGE"


class TradeVertical(str, Enum):
    """Normalized trade/industry tags for filtering."""
    COMMERCIAL_PAVING = "COMMERCIAL_PAVING"
    EXTERIOR_LIGHTING = "EXTERIOR_LIGHTING"
    MEDICAL_BUILD_OUT = "MEDICAL_BUILD_OUT"
    COMMERCIAL_HVAC = "COMMERCIAL_HVAC"
    ELECTRICAL_UPGRADE = "ELECTRICAL_UPGRADE"
    PLUMBING = "PLUMBING"
    EV_INFRASTRUCTURE = "EV_INFRASTRUCTURE"
    ROOFING = "ROOFING"
    GREASE_TRAP_KITCHEN = "GREASE_TRAP_KITCHEN"
    DATA_CENTER_INDUSTRIAL = "DATA_CENTER_INDUSTRIAL"


class RawArtifact(BaseModel):
    """
    Immutable document from municipal portal.
    Every PDF/HTML is hashed and stored before parsing.
    """
    artifact_id: str = Field(..., description="UUID or SHA-256 hash")
    source_url: str = Field(..., description="Original portal URL")
    document_type: str = Field(..., description="'pdf' or 'html'")
    jurisdiction: str = Field(..., description="e.g., 'Coppell, TX'")

    # State machine
    state: str = Field(default="FETCHED", description="FETCHED|TRIAGED|EXTRACTED|ENRICHED|SCORED|ARCHIVED")

    # Change detection
    fetch_timestamp: datetime = Field(default_factory=datetime.utcnow)
    fetch_etag: Optional[str] = Field(default=None, description="HTTP ETag for change detection")
    fetch_status_code: int = Field(default=200)

    # Content
    content_hash_sha256: str = Field(..., description="SHA-256 of raw content")
    file_path: str = Field(..., description="data/raw/{state}/{city}/{date}/{filename}")
    file_size_bytes: int

    # Metadata
    created_at: datetime = Field(default_factory=datetime.utcnow)
    updated_at: datetime = Field(default_factory=datetime.utcnow)


class ExtractedProject(BaseModel):
    """
    Structured commercial development intelligence extracted from RawArtifact.

    ANTI-HALLUCINATION: Every field must be grounded in verbatim_quote.
    If not explicitly stated in document, return None.
    """
    case_or_permit_id: str = Field(..., description="e.g., 'PD-214R11-C' or 'PLSUP 2026-117'")
    jurisdiction: str = Field(..., description="e.g., 'Coppell, TX'")
    stage: ProjectStage
    project_title: str
    site_address_or_intersection: str

    # Optional structured fields (None if not explicitly stated)
    parcel_id: Optional[str] = None
    acreage: Optional[float] = None
    building_sqft: Optional[int] = None
    estimated_valuation_usd: Optional[float] = None
    applicant_or_consultant: Optional[str] = None

    # Trade filtering
    trade_triggers: list[str] = Field(
        default_factory=list,
        description="Normalized tags for subscriber filtering"
    )

    # Critical fine print
    hidden_constraints_and_notes: str = Field(
        default="",
        description="Restrictions, buffer zones, prohibited uses, etc."
    )

    # Grounding (anti-hallucination)
    verbatim_quote: str = Field(..., description="Exact text from source proving extraction")
    source_url: str
    source_page_numbers: list[int]

    # Quality & cost
    confidence_score: float = Field(..., ge=0.0, le=1.0)
    extraction_tokens_input: Optional[int] = None
    extraction_tokens_output: Optional[int] = None
    extraction_cost_usd: Optional[float] = None

    # Metadata
    extracted_at: datetime = Field(default_factory=datetime.utcnow)
    extracted_by_model: str = Field(default="claude-3.5-sonnet")


class SubscriberFilter(BaseModel):
    """
    B2B subscriber preferences for alert filtering.
    """
    subscriber_id: str
    jurisdictions: list[str] = Field(..., description="e.g., ['Coppell, TX', 'Carrollton, TX']")
    trade_verticals: list[str] = Field(
        ...,
        description="e.g., ['COMMERCIAL_PAVING', 'EV_INFRASTRUCTURE']"
    )
    min_acreage: Optional[float] = None
    min_valuation_usd: Optional[float] = None
    keywords_include: list[str] = Field(default_factory=list)
    keywords_exclude: list[str] = Field(default_factory=list)


class DigestPreference(BaseModel):
    """
    7:00 AM digest delivery preferences.
    """
    subscriber_id: str
    alert_time: str = Field(default="07:00", description="HH:MM UTC")
    frequency: str = Field(default="daily", description="'daily' or 'weekly'")
    format: str = Field(default="html", description="'html' or 'json'")


class CostLog(BaseModel):
    """
    Track LLM spending per extraction.
    """
    cost_log_id: str = Field(default_factory=lambda: None, description="UUID")
    project_id: str
    llm_model: str = Field(description="e.g., 'claude-3.5-sonnet' or 'gemini-2.0-flash'")
    base_tokens_input: int
    base_tokens_output: int
    usd_cost: float
    created_at: datetime = Field(default_factory=datetime.utcnow)


class EnrichedProject(BaseModel):
    """
    ExtractedProject + corporate owner details (Phase 2+).
    """
    extracted_project: ExtractedProject

    # Corporate ownership (from CAD + SOS)
    property_owner_name: Optional[str] = None
    owner_entity_type: Optional[str] = None  # 'LLC', 'Corp', 'Individual', etc.
    owner_decision_maker_name: Optional[str] = None
    owner_decision_maker_email: Optional[str] = None
    owner_decision_maker_phone: Optional[str] = None

    # Enrichment quality
    enrichment_confidence: float = Field(default=0.0, ge=0.0, le=1.0)
    enriched_at: Optional[datetime] = None


# ---------------------------------------------------------------------------
# Metro Permit Pipeline (Phase 1 priority — Dallas Metro open-data ingestion)
#
# These models support the "missing trade permit" signal: a structured permit
# feed (Dallas OpenData, TDLR TABS, etc.) is grouped by address into a
# Project, and a TradeLead is raised when a building permit exists with no
# corresponding trade permit (mechanical/electrical/plumbing). This is a
# separate, address-centric flow from ExtractedProject above, which remains
# the model for the document/PDF-extraction flow (Legistar P&Z packets).
# See docs/METRO_PIVOT.md for the rationale.
# ---------------------------------------------------------------------------


class PermitSourceSystem(str, Enum):
    """Upstream system a PermitFiling was ingested from."""
    DALLAS_OPENDATA = "DALLAS_OPENDATA"
    TDLR_TABS = "TDLR_TABS"
    # Any other city's own open-data permit layer (city is on the filing).
    CITY_OPEN_DATA = "CITY_OPEN_DATA"
    # County appraisal-district copy of city permits (e.g. Collin CAD); lags the city.
    APPRAISAL_DISTRICT = "APPRAISAL_DISTRICT"


class LeadStage(str, Enum):
    """Which signal raised a TradeLead."""
    # TDLR TABS registration (>= threshold) with no city building permit yet.
    EARLY_TDLR_REGISTRATION = "EARLY_TDLR_REGISTRATION"
    # City building permit on file with no matching trade permit.
    MISSING_TRADE_PERMIT = "MISSING_TRADE_PERMIT"
    # City building permit on file in a city that does not publish trade
    # permits, so whether a trade contractor was already chosen is unknown.
    NEW_COMMERCIAL_PERMIT = "NEW_COMMERCIAL_PERMIT"


class PermitFiling(BaseModel):
    """
    One raw permit/filing row ingested from a structured municipal or state
    data source (not a PDF). Many PermitFilings join to a single Project via
    normalized_address_key.

    ANTI-HALLUCINATION: trade is only set when permit_type_raw unambiguously
    maps to a known TradeVertical (see engine/permit_joiner.py); otherwise
    None. Never infer a trade from context.
    """
    filing_id: str = Field(..., description="Stable id: f'{source}:{external_permit_number}'")
    source: PermitSourceSystem
    external_permit_number: str = Field(..., description="Permit/RAS number from the source system")

    permit_type_raw: str = Field(..., description="Verbatim permit_type/work_type string from the source")
    trade: Optional[str] = Field(default=None, description="Normalized TradeVertical tag, or None if unclassified")
    is_building_permit: bool = Field(default=False, description="True if permit_type_raw represents the base building/structural permit")

    status: Optional[str] = None
    filed_date: Optional[datetime] = None

    raw_street_address: str
    normalized_address_key: str = Field(..., description="Output of engine.address_normalizer.normalize_address()")
    city: str
    state: str = "TX"
    zip_code: Optional[str] = None

    valuation_usd: Optional[float] = None
    area_sqft: Optional[float] = None
    contractor_raw: Optional[str] = None
    work_description: Optional[str] = None
    project_name: Optional[str] = Field(default=None, description="Registrant's project name (TDLR TABS)")
    tdlr_parties: dict[str, str] | None = None
    tdlr_schedule: dict[str, str] | None = None
    parcel_key: Optional[str] = Field(default=None, description="Source's own lot/block/legal description, when complete")

    source_url: str
    ingested_at: datetime = Field(default_factory=datetime.utcnow)


class Project(BaseModel):
    """
    Address/parcel-level aggregate of one or more PermitFilings.
    """
    project_id: str = Field(..., description="Stable id derived from normalized_address_key")
    canonical_address: str
    normalized_address_key: str
    jurisdiction: str = Field(..., description="e.g., 'Dallas, TX'")
    metro_quadrant: Optional[str] = Field(default=None, description="e.g., 'NORTH_DALLAS_CARROLLTON'")
    zip_code: Optional[str] = Field(default=None, description="Most recent ZIP code reported by a joined filing")

    latest_valuation_usd: Optional[float] = None
    latest_area_sqft: Optional[float] = None
    contractor_raw: Optional[str] = None

    building_permit_filed_date: Optional[datetime] = None
    signal_filing_id: Optional[str] = Field(default=None, description="The live building permit or TDLR registration the leads are based on")
    signal_check: Optional[str] = Field(default=None, description="Why the basis record needs checking first (engine/permit_status.py CHECK_*)")
    other_building_permits: int = Field(default=0, description="Other live building permits at this address in the lead window")
    size_band: Optional[str] = Field(default=None, description="SMALL/CORE/LARGE/MEGA job size (engine/permit_joiner.py size_band)")
    filing_ids: list[str] = Field(default_factory=list, description="All PermitFiling.filing_id rows joined into this project")

    created_at: datetime = Field(default_factory=datetime.utcnow)
    updated_at: datetime = Field(default_factory=datetime.utcnow)


class TradeLead(BaseModel):
    """
    A scored, trade-specific lead raised from a Project: a building permit
    with no matching trade permit filed within the detection window.
    """
    lead_id: str = Field(..., description="Stable id: f'{project_id}:{trade}'")
    project_id: str
    trade: str = Field(..., description="TradeVertical this lead applies to")
    lead_stage: LeadStage = LeadStage.MISSING_TRADE_PERMIT

    priority_score: int = Field(..., ge=1, le=100)
    missing_permit_types: list[str] = Field(default_factory=list, description="Trade permit types expected but not found")
    days_since_building_permit: Optional[int] = None

    estimated_scope_summary: str = Field(default="", description="Deterministic summary built from filing fields, never LLM-invented facts")
    source_filing_ids: list[str] = Field(default_factory=list)
    same_parcel_permit: Optional[dict[str, str]] = Field(
        default=None, description="A permit for this trade filed on the same parcel under another address"
    )

    is_active: bool = Field(default=True, description="False once a matching trade permit appears or lead goes stale")
    created_at: datetime = Field(default_factory=datetime.utcnow)
    updated_at: datetime = Field(default_factory=datetime.utcnow)
