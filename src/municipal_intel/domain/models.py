"""
Domain models for municipal intelligence extraction.

These are core business entities with ZERO external dependencies.
Pydantic v2 for strict validation.
"""

from datetime import datetime
from typing import Optional
from enum import Enum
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
