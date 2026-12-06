"""Custom exceptions for municipal intelligence."""


class MunicipalIntelError(Exception):
    """Base exception."""
    pass


class ValidationError(MunicipalIntelError):
    """Pydantic validation failed."""
    pass


class ExtractionError(MunicipalIntelError):
    """LLM extraction failed or produced invalid output."""
    pass


class PortalError(MunicipalIntelError):
    """Portal connector failed (network, parsing, etc.)."""
    pass


class EnrichmentError(MunicipalIntelError):
    """Entity enrichment failed."""
    pass


class StorageError(MunicipalIntelError):
    """Artifact storage failed."""
    pass
