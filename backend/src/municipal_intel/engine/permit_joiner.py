"""
Missing-trade-permit joiner — the core "connect the dots" signal.

Pure business logic: groups already-classified PermitFiling rows (see
adapters/connectors/*.py for classification) by normalized address into a
Project, then raises a TradeLead whenever a building permit is on file with
no corresponding trade permit (HVAC, Electrical, Plumbing) within the
detection window. Zero I/O, zero framework imports — fully unit-testable.

Core signal (from the Dallas Metro pivot): a "Building (BU) Commercial
Finish Out" (or similar) permit with no matching "Commercial Mechanical
Permit" filed at the same address = an un-bid HVAC job.
"""

import math
from datetime import datetime, timezone

from municipal_intel.domain.models import (
    LeadStage,
    PermitFiling,
    PermitSourceSystem,
    Project,
    TradeLead,
    TradeVertical,
)
from municipal_intel.engine.permit_status import is_cancelled, is_closed

# Trade verticals checked for a missing permit against each building permit.
WATCHED_TRADES: tuple[str, ...] = (
    TradeVertical.COMMERCIAL_HVAC.value,
    TradeVertical.ELECTRICAL_UPGRADE.value,
    TradeVertical.PLUMBING.value,
)

# A building permit must be at least this old before we raise a lead (avoids
# flagging projects where the trade permit simply hasn't been filed yet this
# week) and at most this old before the lead is considered stale.
DEFAULT_MIN_DAYS_SINCE_BUILDING_PERMIT = 5
DEFAULT_MAX_DAYS_SINCE_BUILDING_PERMIT = 180


def _project_id_for(normalized_address_key: str, jurisdiction: str) -> str:
    return f"{jurisdiction.lower().replace(' ', '_').replace(',', '')}:{normalized_address_key}"


# Ranking-only stand-in for missing valuations (Dallas leaves `value` blank on
# most base permits but reports area). Never displayed as a project value.
RANKING_USD_PER_SQFT = 100.0


def _priority_score(
    valuation_usd: float | None, days_since_building_permit: int, area_sqft: float | None = None
) -> int:
    """
    Deterministic 1-100 score. Never an LLM guess: larger, fresher jobs
    score higher. Documented so it is explainable to a subscriber. When the
    value is unknown, size ranks the job as if it cost RANKING_USD_PER_SQFT.
    """
    size_usd = valuation_usd or ((area_sqft or 0) * RANKING_USD_PER_SQFT)
    valuation_component = 0
    if size_usd > 0:
        valuation_component = min(60, int(math.log10(max(size_usd, 1.0)) * 10))

    if days_since_building_permit <= 10:
        freshness_component = 30
    elif days_since_building_permit <= 30:
        freshness_component = 15
    elif days_since_building_permit <= 90:
        freshness_component = 5
    else:
        freshness_component = 0

    return max(1, min(100, valuation_component + freshness_component + 10))


def _as_utc(value: datetime) -> datetime:
    return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)


def _trades_filed_since(filings: list[PermitFiling], since: datetime) -> set[str]:
    """Trades with a permit on or after `since`. Cancelled trade permits don't count."""
    return {
        f.trade
        for f in filings
        if f.trade is not None
        and f.filed_date is not None
        and _as_utc(f.filed_date) >= since
        and not is_cancelled(f.status)
    }


def _size_prefix(project: Project) -> str:
    """'$250,000 ' when the value is known, else '12,000 sq ft ', else ''."""
    if project.latest_valuation_usd:
        return f"${project.latest_valuation_usd:,.0f} "
    if project.latest_area_sqft:
        return f"{project.latest_area_sqft:,.0f} sq ft "
    return ""


def _early_registration_leads(
    project: Project,
    group: list[PermitFiling],
    registration: PermitFiling,
    now: datetime,
    max_days: int,
) -> list[TradeLead]:
    """TDLR registration with no city building permit yet: the earliest bid window."""
    registered_on = _as_utc(registration.filed_date)
    days_since = (now - registered_on).days
    if days_since < 0 or days_since > max_days:
        return []

    trades_present = _trades_filed_since(group, registered_on)
    value = _size_prefix(project)
    return [
        TradeLead(
            lead_id=f"{project.project_id}:{trade}",
            project_id=project.project_id,
            trade=trade,
            lead_stage=LeadStage.EARLY_TDLR_REGISTRATION,
            priority_score=_priority_score(project.latest_valuation_usd, days_since, project.latest_area_sqft),
            missing_permit_types=[trade],
            days_since_building_permit=None,
            estimated_scope_summary=(
                f"{value}{registration.permit_type_raw} at {project.canonical_address}; "
                f"registered with TDLR {days_since} days ago, no city building permit or "
                f"{trade} permit on file yet."
            ),
            source_filing_ids=[f.filing_id for f in group],
        )
        for trade in WATCHED_TRADES
        if trade not in trades_present
    ]


# Score penalty for leads whose trade status can't be checked, so they always
# rank below an otherwise identical verified missing-trade-permit lead.
UNVERIFIED_TRADE_PENALTY = 15


def _unverified_trade_leads(
    project: Project,
    group: list[PermitFiling],
    building_permit: PermitFiling,
    days_since: int,
) -> list[TradeLead]:
    """New commercial building permit in a city that publishes no trade permits."""
    score = _priority_score(project.latest_valuation_usd, days_since, project.latest_area_sqft)
    return [
        TradeLead(
            lead_id=f"{project.project_id}:{trade}",
            project_id=project.project_id,
            trade=trade,
            lead_stage=LeadStage.NEW_COMMERCIAL_PERMIT,
            priority_score=max(1, score - UNVERIFIED_TRADE_PENALTY),
            missing_permit_types=[trade],
            days_since_building_permit=days_since,
            estimated_scope_summary=(
                _size_prefix(project)
                + f"{building_permit.permit_type_raw} at {project.canonical_address}; "
                f"building permit filed {days_since} days ago. This city does not publish "
                f"{trade} permits, so whether a contractor is already chosen is unknown."
            ),
            source_filing_ids=[f.filing_id for f in group],
        )
        for trade in WATCHED_TRADES
    ]


def join_permits_into_projects(
    filings: list[PermitFiling],
    as_of: datetime | None = None,
    min_days_since_building_permit: int = DEFAULT_MIN_DAYS_SINCE_BUILDING_PERMIT,
    max_days_since_building_permit: int = DEFAULT_MAX_DAYS_SINCE_BUILDING_PERMIT,
    cities_without_trade_permits: frozenset[str] | set[str] = frozenset(),
) -> tuple[list[Project], list[TradeLead]]:
    """
    Group filings by normalized address and detect missing trade permits.

    `cities_without_trade_permits` lists jurisdictions ("Arlington, TX")
    whose data has no trade permits; their building permits raise weaker
    NEW_COMMERCIAL_PERMIT leads (trade status unknown) instead.

    Filings with an empty normalized_address_key are skipped (never grouped
    under a blank key — see address_normalizer.normalize_address).

    Returns (projects, trade_leads). One Project per address; zero or more
    TradeLeads per Project (one per missing watched trade).
    """
    now = as_of or datetime.now(timezone.utc)

    # The same street address can exist in several cities, so the city is part of the key.
    groups: dict[tuple[str, str, str], list[PermitFiling]] = {}
    for filing in filings:
        key = filing.normalized_address_key
        if not key:
            continue
        city_key = ((filing.city or "").strip().lower(), (filing.state or "").strip().upper(), key)
        groups.setdefault(city_key, []).append(filing)

    projects: list[Project] = []
    trade_leads: list[TradeLead] = []

    for (_city, _state, key), group in groups.items():
        group_sorted = sorted(group, key=lambda f: f.filed_date or now)
        jurisdiction = f"{group_sorted[0].city}, {group_sorted[0].state}"
        project_id = _project_id_for(key, jurisdiction)

        building_filings = [f for f in group_sorted if f.is_building_permit]
        tdlr_filings = [
            f for f in group_sorted
            if f.source == PermitSourceSystem.TDLR_TABS and f.filed_date is not None
        ]
        # Void, withdrawn or finaled records can't signal upcoming work.
        live_building = [f for f in building_filings if f.filed_date is not None and not is_closed(f.status)]
        live_tdlr = [f for f in tdlr_filings if not is_closed(f.status)]
        if live_building:
            signal: PermitFiling | None = live_building[-1]
        elif building_filings:
            signal = None
        else:
            signal = live_tdlr[-1] if live_tdlr else None
        # The record shown as the lead's basis; a closed one only for jobs that no longer raise leads.
        basis = signal or (building_filings[-1] if building_filings else None)

        # TDLR registrations fill in size/value only until a city building permit exists.
        valuation_filings = live_building or building_filings or live_tdlr or tdlr_filings
        latest_valuation = next(
            (f.valuation_usd for f in reversed(valuation_filings) if f.valuation_usd is not None),
            None,
        )
        latest_area = next(
            (f.area_sqft for f in reversed(valuation_filings) if f.area_sqft is not None),
            None,
        )

        # Address, ZIP and contractor come from the lead's own record, never from
        # another filing that merely shares the street address.
        project = Project(
            project_id=project_id,
            canonical_address=(
                basis.raw_street_address
                if basis is not None
                else max(group_sorted, key=lambda f: len(f.raw_street_address)).raw_street_address
            ),
            normalized_address_key=key,
            jurisdiction=jurisdiction,
            zip_code=(basis.zip_code if basis is not None else None)
            or next((f.zip_code for f in reversed(group_sorted) if f.zip_code), None),
            latest_valuation_usd=latest_valuation,
            latest_area_sqft=latest_area,
            contractor_raw=basis.contractor_raw if basis is not None and basis.is_building_permit else None,
            building_permit_filed_date=basis.filed_date if basis is not None and basis.is_building_permit else None,
            signal_filing_id=basis.filing_id if basis is not None else None,
            filing_ids=[f.filing_id for f in group_sorted],
        )
        projects.append(project)

        if signal is None:
            continue

        if not signal.is_building_permit:
            trade_leads.extend(
                _early_registration_leads(project, group_sorted, signal, now, max_days_since_building_permit)
            )
            continue

        latest_building_permit = signal

        filed_date = latest_building_permit.filed_date
        if filed_date.tzinfo is None:
            filed_date = filed_date.replace(tzinfo=timezone.utc)
        days_since = (now - filed_date).days

        if days_since < min_days_since_building_permit or days_since > max_days_since_building_permit:
            continue

        if jurisdiction in cities_without_trade_permits:
            trade_leads.extend(
                _unverified_trade_leads(project, group_sorted, latest_building_permit, days_since)
            )
            continue

        trades_present = _trades_filed_since(group_sorted, filed_date)

        for trade in WATCHED_TRADES:
            if trade in trades_present:
                continue

            lead = TradeLead(
                lead_id=f"{project_id}:{trade}",
                project_id=project_id,
                trade=trade,
                priority_score=_priority_score(project.latest_valuation_usd, days_since, project.latest_area_sqft),
                missing_permit_types=[trade],
                days_since_building_permit=days_since,
                estimated_scope_summary=(
                    _size_prefix(project)
                    + f"{latest_building_permit.permit_type_raw} at {project.canonical_address}; "
                    f"building permit filed {days_since} days ago with no {trade} permit on file."
                ),
                source_filing_ids=[f.filing_id for f in group_sorted],
            )
            trade_leads.append(lead)

    return projects, trade_leads
