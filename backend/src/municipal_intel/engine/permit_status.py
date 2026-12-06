"""
What a source's permit/registration status means for lead detection.

Statuses are matched case-insensitively against the exact strings the
sources publish (audited in production 2026-12-06: Fort Worth uses Void,
Withdrawn, Finaled, Incomplete Submittal; TDLR uses Inspection Completed and
can use Project Closed per its published status codes).
Dallas and the appraisal district publish no status, which means "unknown",
never "closed".
"""

# No work will happen under this record.
CANCELLED_STATUSES = frozenset({"void", "voided", "withdrawn", "cancelled", "canceled", "denied", "revoked"})

# The work under this record is finished, or the permit lapsed.
FINISHED_STATUSES = frozenset({
    "finaled", "final", "completed", "expired", "closed",
    "inspection completed", "project closed",  # TDLR TABS labels
})

# Applications the city hasn't accepted as complete still raise leads; the
# frontend (INCOMPLETE_APPLICATION_STATUSES in lib/priority.ts) keeps them out
# of "Call first" and My Next 5.


def _normalized(status: str | None) -> str:
    return (status or "").strip().lower()


def is_cancelled(status: str | None) -> bool:
    return _normalized(status) in CANCELLED_STATUSES


def is_closed(status: str | None) -> bool:
    """Cancelled or finished: the record can no longer signal upcoming work."""
    normalized = _normalized(status)
    return normalized in CANCELLED_STATUSES or normalized in FINISHED_STATUSES
