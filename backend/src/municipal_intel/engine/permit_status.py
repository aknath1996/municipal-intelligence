"""
What a source's permit/registration status means for lead detection.

Statuses are matched case-insensitively against the exact strings the
sources publish (audited in production 2026-12-06: Fort Worth uses Issued,
Approved, Plan Review, Awaiting Client Reply, Pending, Incomplete Submittal,
Void, Withdrawn, Finaled; Arlington uses Issued, Approved for Issue,
Finaled; TDLR uses the labels in adapters/connectors/tdlr_tabs.py).
Dallas open data and the appraisal district publish no status. A building
permit with no status needs verification and is never treated as closed.

Unknown statuses fail closed: a lead based on a record whose status isn't
listed here is "Verify first" (signal check UNRECOGNIZED_STATUS), and
run-metro warns so the lists can be updated.
"""

import re

# No work will happen under this record.
CANCELLED_STATUSES = frozenset({
    "void", "voided", "withdrawn", "cancelled", "canceled", "denied", "revoked",
    "closed - denied", "closed - withdrawn", "closed - cancelled", "closed - canceled",
})

# The work under this record is finished, or the permit lapsed.
FINISHED_STATUSES = frozenset({
    "finaled", "final", "completed", "complete", "expired", "closed",
    "closed - complete", "closed - expired", "permit expired", "pending co",  # DallasNow Accela labels
    "closed - pass", "closed - founded", "temporary certificate",  # McKinney EnerGov labels
    "inspection completed", "project closed",  # TDLR TABS labels
})

# The application or registration is moving through the normal process.
LIVE_STATUSES = frozenset({
    "issued", "permit issued", "approved", "approved for issue", "plan review", "awaiting client reply", "pending",
    "inspection phase", "in review", "ready to issue", "awaiting payment",  # DallasNow Accela labels
    "payment due", "revisions required", "additional info required", "document received", "requires resubmittal",
    # TDLR TABS labels
    "project registered", "review pending", "review complete", "preliminary review pending",
    "preliminary plan review", "inspection scheduled", "inspection process",
})

# The city hasn't accepted the application as complete, or it is at risk of lapsing.
INCOMPLETE_STATUSES = frozenset({"incomplete submittal", "application about to expire"})

# Dallas publishes no status. Its staff sometimes write "DO NOT ISSUE/PROCESS"
# into the description; connectors record that as this status. ("WE DO NOT
# PROCESS COMPLETE WORK STARTED" is standard residential boilerplate, not a hold.)
CITY_HOLD_NOTE_STATUS = "Hold note in city record"
_HOLD_NOTE = re.compile(r"\bdo\s+not\s+(?:issue|process)\b(?!\s+complete\s+work)", re.IGNORECASE)

# Why a lead's own record needs checking before anyone calls (projects.signal_check).
# Leads with any of these are "Verify first" and never Call first / My Next 5.
CHECK_INCOMPLETE = "INCOMPLETE"
CHECK_CITY_HOLD = "CITY_HOLD"
CHECK_MISSING_STATUS = "MISSING_STATUS"
CHECK_UNRECOGNIZED_STATUS = "UNRECOGNIZED_STATUS"
CHECK_CLOSED = "CLOSED"
CHECK_UNCONFIRMED = "UNCONFIRMED"


def status_from_hold_note(description: str | None) -> str | None:
    return CITY_HOLD_NOTE_STATUS if description and _HOLD_NOTE.search(description) else None


def _normalized(status: str | None) -> str:
    return (status or "").strip().lower()


def is_cancelled(status: str | None) -> bool:
    return _normalized(status) in CANCELLED_STATUSES


def is_closed(status: str | None) -> bool:
    """Cancelled or finished: the record can no longer signal upcoming work."""
    normalized = _normalized(status)
    return normalized in CANCELLED_STATUSES or normalized in FINISHED_STATUSES


def is_recognized(status: str | None) -> bool:
    """No status (the source has none) or one whose meaning we know."""
    normalized = _normalized(status)
    return (
        not normalized
        or normalized in LIVE_STATUSES
        or normalized in INCOMPLETE_STATUSES
        or normalized in CANCELLED_STATUSES
        or normalized in FINISHED_STATUSES
        or normalized == _normalized(CITY_HOLD_NOTE_STATUS)
    )


def status_check(status: str | None) -> str | None:
    """The signal check a record's own status calls for, if any."""
    normalized = _normalized(status)
    if is_closed(status):
        return CHECK_CLOSED
    if normalized in INCOMPLETE_STATUSES:
        return CHECK_INCOMPLETE
    if normalized == _normalized(CITY_HOLD_NOTE_STATUS):
        return CHECK_CITY_HOLD
    if not is_recognized(status):
        return CHECK_UNRECOGNIZED_STATUS
    return None
