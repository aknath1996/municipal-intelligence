"""
Port interfaces (Protocols) for hexagonal architecture.

These define contracts for all external dependencies (storage, LLMs, connectors).
Implementations sit in adapters/.
"""

from typing import Protocol, Optional, Any
from datetime import datetime
from municipal_intel.domain.models import (
    RawArtifact,
    ExtractedProject,
    SubscriberFilter,
    DigestPreference,
    EnrichedProject,
)


class ArtifactStore(Protocol):
    """
    Interface for storing and retrieving immutable raw documents.
    Implementation: LocalDiskStore, R2ObjectStore, S3Store
    """

    def store(self, artifact: RawArtifact, content: bytes) -> str:
        """
        Store artifact with content.
        Returns: artifact_id (SHA-256 hash)
        """
        ...

    def fetch(self, artifact_id: str) -> Optional[bytes]:
        """Retrieve artifact content by ID."""
        ...

    def exists(self, artifact_id: str) -> bool:
        """Check if artifact exists."""
        ...

    def list_by_jurisdiction(self, jurisdiction: str, state: Optional[str] = None) -> list[RawArtifact]:
        """List all artifacts for a jurisdiction (optionally filtered by state)."""
        ...


class PortalConnector(Protocol):
    """
    Interface for fetching documents from municipal portals.
    Implementation: LegistarConnector, WebAgendaConnector
    """

    def fetch_documents(self, jurisdiction: str) -> list[tuple[str, bytes]]:
        """
        Fetch documents from portal.
        Returns: list of (url, content_bytes) tuples
        """
        ...


class DocumentExtractor(Protocol):
    """
    Interface for structured extraction from documents.
    Two-stage: PageTriageFilter (deterministic) → LLMExtractor (selective)
    """

    def triage_pages(self, artifact: RawArtifact, content: bytes) -> list[tuple[int, str]]:
        """
        Stage A: Deterministic page scoring.
        Returns: list of (page_number, text) for high-signal pages only.
        """
        ...

    def extract_project(
        self,
        artifact: RawArtifact,
        pages: list[tuple[int, str]],
    ) -> Optional[ExtractedProject]:
        """
        Stage B: LLM extraction from triaged pages.
        Returns: ExtractedProject if valid, None if extraction fails.
        """
        ...


class EntityEnricher(Protocol):
    """
    Interface for attaching corporate owner + decision-maker details.
    Implementation: TxCadSosEnricher, NullEnricher
    """

    def enrich(self, project: ExtractedProject) -> Optional[EnrichedProject]:
        """
        Enrich project with corporate owner details via CAD + SOS APIs.
        Returns: EnrichedProject with owner_name, decision_maker email, etc.
        """
        ...


class Scorer(Protocol):
    """
    Interface for relevance scoring (trade-specific).
    Implementation: BaseScorer, SubscriberScorer, LLMScorer
    """

    def score(self, project: ExtractedProject) -> float:
        """
        Score project relevance (0.0–1.0).
        Base scorer ignores subscriber context.
        """
        ...

    def score_for_subscriber(self, project: ExtractedProject, subscriber_filter: SubscriberFilter) -> float:
        """
        Score project relevance for a specific subscriber.
        Takes trade verticals, jurisdictions, budget constraints into account.
        """
        ...


class AlertNotifier(Protocol):
    """
    Interface for sending digest alerts to subscribers.
    Implementation: HtmlFileNotifier, ResendEmailNotifier, WebhookNotifier
    """

    def send_digest(
        self,
        subscriber_id: str,
        preference: DigestPreference,
        projects: list[ExtractedProject],
    ) -> bool:
        """
        Send 7:00 AM digest of filtered projects to subscriber.
        Returns: True if sent successfully, False otherwise.
        """
        ...


class Repository(Protocol):
    """
    Interface for data persistence (ORM).
    Implementation: SQLAlchemyRepository (SQLite/PostgreSQL)
    """

    def save_artifact(self, artifact: RawArtifact) -> None:
        """Save RawArtifact to database."""
        ...

    def get_artifact(self, artifact_id: str) -> Optional[RawArtifact]:
        """Retrieve RawArtifact by ID."""
        ...

    def save_project(self, project: ExtractedProject) -> None:
        """Save ExtractedProject to database."""
        ...

    def get_project(self, project_id: str) -> Optional[ExtractedProject]:
        """Retrieve ExtractedProject by ID."""
        ...

    def query_projects(
        self,
        jurisdiction: Optional[str] = None,
        stage: Optional[str] = None,
        min_confidence: float = 0.0,
    ) -> list[ExtractedProject]:
        """Query projects by filters."""
        ...
