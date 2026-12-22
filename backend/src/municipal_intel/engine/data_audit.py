"""
Automated data-integrity audit for the MinLane metro pipeline.

Runs against Neon after `build-leads` (zero external network calls) to catch
ingestion regressions, stale city feeds, closed-permit leaks, suite-level
address-join misses, and noisy contractor contact data before daily digests
go out.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import text as sa_text
from sqlalchemy.engine import Engine

from municipal_intel.engine.permit_status import is_closed

_BAD_PORTAL_SQL = r"(?:ach|payment|billing|invoice|free-?estimate|insights|blog|news|video|/20[0-9]{2}/[0-9]{2}/|/expertise/?$|/services/?$)"
_SINGLE_FAMILY_RESIDENTIAL_SQL = r"\y(?:single[\s-]+family|1\s*(?:&|and)\s*2\s*family|one\s+and\s+two\s+family|residential\s+dwelling)\y"
_PERSONAL_EMAIL_DOMAINS = (
    "gmail.com", "googlemail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com", "aol.com",
)


@dataclass(frozen=True)
class SourceFreshness:
    source_id: str
    jurisdiction: str
    last_rows: Optional[int]
    last_success_at: Optional[datetime]
    last_error: Optional[str]
    latest_filed_date: Optional[datetime]
    filing_lag_days: Optional[int]
    status: str  # "OK" | "WARN"
    note: str = ""


@dataclass(frozen=True)
class CityCoverageSummary:
    jurisdiction: str
    early_tdlr: int
    missing_trade: int
    new_commercial: int
    latest_filed_date: Optional[datetime]


@dataclass(frozen=True)
class AuditReport:
    checked_at: datetime
    sources: list[SourceFreshness]
    cities: list[CityCoverageSummary]
    closed_leaks: int
    suite_mismatch_suspects: int
    bad_bid_portals: int
    personal_emails: int
    contractors_total: int
    contractors_with_phone: int
    contractors_with_website: int
    contractors_with_email: int
    contractors_with_portal: int
    residential_leaks: int = 0
    warnings: list[str] = field(default_factory=list)

    @property
    def has_critical_issues(self) -> bool:
        return (
            self.closed_leaks > 0
            or self.residential_leaks > 0
            or self.bad_bid_portals > 0
            or self.personal_emails > 0
        )


def evaluate_source_freshness(
    *,
    source_id: str,
    jurisdiction: str,
    is_appraisal_district: bool,
    last_rows: Optional[int],
    last_success_at: Optional[datetime],
    last_error: Optional[str],
    latest_filed_date: Optional[datetime],
    now: datetime,
) -> SourceFreshness:
    """Classify one configured source as OK or WARN based on fetch status and filing lag."""
    max_lag = 75 if is_appraisal_district else 14
    lag_days: Optional[int] = None
    if latest_filed_date is not None:
        dt = latest_filed_date if latest_filed_date.tzinfo else latest_filed_date.replace(tzinfo=timezone.utc)
        lag_days = max(0, (now - dt).days)

    reasons: list[str] = []
    if last_error:
        reasons.append(f"last fetch error: {last_error[:80]}")
    if last_rows is not None and last_rows == 0:
        reasons.append("0 rows fetched")
    if lag_days is None:
        reasons.append("no filings stored")
    elif lag_days > max_lag:
        reasons.append(f"latest filing is {lag_days}d old (>{max_lag}d threshold)")

    return SourceFreshness(
        source_id=source_id,
        jurisdiction=jurisdiction,
        last_rows=last_rows,
        last_success_at=last_success_at,
        last_error=last_error,
        latest_filed_date=latest_filed_date,
        filing_lag_days=lag_days,
        status="WARN" if reasons else "OK",
        note="; ".join(reasons),
    )


def run_metro_audit(engine: Engine, config: dict[str, Any], *, now: Optional[datetime] = None) -> AuditReport:
    """Run all automated data-integrity checks against Neon for a metro config."""
    ts = now or datetime.now(timezone.utc)
    sources_cfg = config.get("permit_sources") or []

    with engine.connect() as conn:
        # 1. Fetch status per configured source_id
        status_rows = {
            r[0]: (r[1], r[2], r[3])
            for r in conn.execute(
                sa_text("SELECT source_id, last_rows, last_success_at, last_error FROM source_fetch_status")
            ).all()
        }

        # Latest filed_date per (jurisdiction, source_system)
        latest_by_jur_src = {
            (r[0], r[1]): r[2]
            for r in conn.execute(
                sa_text(
                    """
                    SELECT p.jurisdiction, f.source, max(f.filed_date)
                      FROM permits_and_filings f
                      JOIN projects p ON p.project_id = f.project_id
                     WHERE f.filed_date IS NOT NULL AND f.filed_date <= now()
                     GROUP BY p.jurisdiction, f.source
                    """
                )
            ).all()
        }

        sources: list[SourceFreshness] = []
        warnings: list[str] = []
        for src in sources_cfg:
            sid = src["id"]
            connector = src.get("connector", "")
            opts = src.get("options") or {}
            is_appraisal = opts.get("source_system") == "APPRAISAL_DISTRICT"
            source_enum = (
                "TDLR_TABS"
                if connector == "tdlr_tabs"
                else "DALLAS_OPENDATA"
                if connector == "dallas_opendata"
                else "APPRAISAL_DISTRICT"
                if is_appraisal
                else "CITY_OPEN_DATA"
            )
            jurs = src.get("jurisdictions") or ([src["jurisdiction"]] if src.get("jurisdiction") else [])
            latest_dt: Optional[datetime] = None
            for j in jurs:
                cand = latest_by_jur_src.get((j, source_enum))
                if cand and (latest_dt is None or cand > latest_dt):
                    latest_dt = cand

            last_rows, last_success_at, last_error = status_rows.get(sid, (None, None, None))
            sf = evaluate_source_freshness(
                source_id=sid,
                jurisdiction=", ".join(j.replace(", TX", "") for j in jurs),
                is_appraisal_district=is_appraisal,
                last_rows=last_rows,
                last_success_at=last_success_at,
                last_error=last_error,
                latest_filed_date=latest_dt,
                now=ts,
            )
            sources.append(sf)
            if sf.status == "WARN":
                warnings.append(f"[{sf.source_id}] {sf.note}")

        # 2. Per-city active lead coverage
        city_rows = conn.execute(
            sa_text(
                """
                WITH active_proj AS (
                    SELECT p.project_id,
                           p.jurisdiction,
                           min(tl.lead_stage) AS stage,
                           sf.filed_date
                      FROM trade_leads tl
                      JOIN projects p ON p.project_id = tl.project_id
                      LEFT JOIN permits_and_filings sf ON sf.filing_id = p.signal_filing_id
                     WHERE tl.is_active = TRUE
                       AND p.signal_check IS NULL
                     GROUP BY p.project_id, p.jurisdiction, sf.filed_date
                )
                SELECT jurisdiction,
                       count(*) FILTER (WHERE stage = 'EARLY_TDLR_REGISTRATION') AS early_tdlr,
                       count(*) FILTER (WHERE stage = 'MISSING_TRADE_PERMIT') AS missing_trade,
                       count(*) FILTER (WHERE stage = 'NEW_COMMERCIAL_PERMIT') AS new_commercial,
                       max(filed_date) FILTER (WHERE filed_date <= now()) AS latest_filed
                  FROM active_proj
                 GROUP BY jurisdiction
                 ORDER BY jurisdiction
                """
            )
        ).all()
        cities = [
            CityCoverageSummary(
                jurisdiction=r[0],
                early_tdlr=int(r[1] or 0),
                missing_trade=int(r[2] or 0),
                new_commercial=int(r[3] or 0),
                latest_filed_date=r[4],
            )
            for r in city_rows
        ]

        # 3. Closed/dead status leak check among clean (signal_check IS NULL) active leads
        status_samples = conn.execute(
            sa_text(
                """
                SELECT DISTINCT coalesce(sf.verified_closed_status, h.portal_status, sf.status) AS eff_status,
                                count(DISTINCT p.project_id)
                  FROM trade_leads tl
                  JOIN projects p ON p.project_id = tl.project_id
                  JOIN permits_and_filings sf ON sf.filing_id = p.signal_filing_id
                  LEFT JOIN permit_hydration h ON h.filing_id = sf.filing_id
                 WHERE tl.is_active = TRUE
                   AND p.signal_check IS NULL
                 GROUP BY eff_status
                """
            )
        ).all()
        closed_leaks = sum(int(cnt) for st, cnt in status_samples if st and is_closed(st))
        if closed_leaks > 0:
            warnings.append(f"CRITICAL: {closed_leaks} clean active project(s) have a closed/dead permit status")

        # 3b. Single-family residential leak check among clean active leads
        residential_leaks = int(
            conn.execute(
                sa_text(
                    """
                    SELECT count(DISTINCT p.project_id)
                      FROM trade_leads tl
                      JOIN projects p ON p.project_id = tl.project_id
                      JOIN permits_and_filings sf ON sf.filing_id = p.signal_filing_id
                     WHERE tl.is_active = TRUE
                       AND p.signal_check IS NULL
                       AND (
                           coalesce(sf.work_description, '') ~* :res_re
                           OR coalesce(sf.permit_type_raw, '') ~* :res_re
                       )
                    """
                ),
                {"res_re": _SINGLE_FAMILY_RESIDENTIAL_SQL},
            ).scalar()
            or 0
        )
        if residential_leaks > 0:
            warnings.append(
                f"CRITICAL: {residential_leaks} clean active project(s) match single-family residential scope"
            )

        # 4. Suite / unit address-mismatch suspects (Dallas & Fort Worth)
        #    Checks if a MISSING_TRADE_PERMIT lead has a matching trade permit filed on/after
        #    the building permit sharing the exact same leading street number + street name
        #    in the same city, differing only by suite/unit.
        suite_re = r"\s+(?:ste|suite|unit|apt|bldg|fl|floor|rm|room|#).*$"
        suite_mismatch = conn.execute(
            sa_text(
                """
                WITH open_missing AS (
                    SELECT DISTINCT p.project_id,
                           p.jurisdiction,
                           tl.trade,
                           sf.filed_date AS bldg_date,
                           regexp_replace(p.normalized_address_key, :suite_re, '', 'i') AS base_addr
                      FROM trade_leads tl
                      JOIN projects p ON p.project_id = tl.project_id
                      JOIN permits_and_filings sf ON sf.filing_id = p.signal_filing_id
                     WHERE tl.is_active = TRUE
                       AND tl.lead_stage = 'MISSING_TRADE_PERMIT'
                       AND p.signal_check IS NULL
                       AND sf.filed_date IS NOT NULL
                ),
                trade_filings AS (
                    SELECT DISTINCT p.jurisdiction,
                           f.trade,
                           f.filed_date AS trade_date,
                           regexp_replace(p.normalized_address_key, :suite_re, '', 'i') AS base_addr,
                           p.project_id
                      FROM permits_and_filings f
                      JOIN projects p ON p.project_id = f.project_id
                     WHERE f.trade IS NOT NULL
                       AND f.filed_date IS NOT NULL
                )
                SELECT count(DISTINCT (m.project_id, m.trade))
                  FROM open_missing m
                  JOIN trade_filings t
                    ON t.jurisdiction = m.jurisdiction
                   AND t.trade = m.trade
                   AND t.base_addr = m.base_addr
                   AND t.project_id <> m.project_id
                   AND t.trade_date >= m.bldg_date
                 WHERE length(m.base_addr) >= 6
                """
            ),
            {"suite_re": suite_re},
        ).scalar() or 0
        suite_mismatch_suspects = int(suite_mismatch)
        if suite_mismatch_suspects > 0:
            warnings.append(
                f"{suite_mismatch_suspects} open trade lead(s) have a matching trade permit on another suite at the same base address"
            )

        # 5. Contractor contact integrity
        c_row = conn.execute(
            sa_text(
                f"""
                SELECT count(*),
                       count(business_phone),
                       count(business_website),
                       count(estimating_email),
                       count(bid_portal_url),
                       count(*) FILTER (WHERE bid_portal_url IS NOT NULL AND bid_portal_url ~* :bad_portal),
                       count(*) FILTER (WHERE estimating_email IS NOT NULL AND split_part(lower(estimating_email), '@', 2) = ANY(:personal_domains))
                  FROM contractors
                """
            ),
            {"bad_portal": _BAD_PORTAL_SQL, "personal_domains": list(_PERSONAL_EMAIL_DOMAINS)},
        ).one()

        bad_bid_portals = int(c_row[5] or 0)
        personal_emails = int(c_row[6] or 0)
        if bad_bid_portals > 0:
            warnings.append(f"CRITICAL: {bad_bid_portals} contractor(s) have a non-bidding false-positive bid_portal_url")
        if personal_emails > 0:
            warnings.append(f"CRITICAL: {personal_emails} contractor(s) have a personal webmail domain in estimating_email")

        # Warn (non-critical) if bulk Accela report syncs stop updating for >3 days.
        hyd_rows = conn.execute(
            sa_text(
                """
                SELECT portal_family, max(hydrated_at)
                  FROM permit_hydration
                 WHERE portal_family IN ('DALLASNOW_REPORT', 'FORTWORTH_REPORT')
                   AND last_error IS NULL
                 GROUP BY portal_family
                """
            )
        ).fetchall()
        for family, newest_hyd in hyd_rows:
            if newest_hyd is None:
                continue
            hyd_dt = newest_hyd if newest_hyd.tzinfo else newest_hyd.replace(tzinfo=timezone.utc)
            age_days = max(0, (ts - hyd_dt).days)
            if age_days > 3:
                warnings.append(
                    f"WARN: bulk report `{family}` has not hydrated any permits in {age_days}d"
                )

    return AuditReport(
        checked_at=ts,
        sources=sources,
        cities=cities,
        closed_leaks=closed_leaks,
        residential_leaks=residential_leaks,
        suite_mismatch_suspects=suite_mismatch_suspects,
        bad_bid_portals=bad_bid_portals,
        personal_emails=personal_emails,
        contractors_total=int(c_row[0] or 0),
        contractors_with_phone=int(c_row[1] or 0),
        contractors_with_website=int(c_row[2] or 0),
        contractors_with_email=int(c_row[3] or 0),
        contractors_with_portal=int(c_row[4] or 0),
        warnings=warnings,
    )


def format_audit_markdown(report: AuditReport) -> str:
    """Render a concise Markdown report suitable for CLI output or $GITHUB_STEP_SUMMARY."""
    lines: list[str] = [
        f"## MinLane Daily Data-Integrity Audit ({report.checked_at.strftime('%Y-%m-%d %H:%M UTC')})",
        "",
        "### Integrity Invariants",
        f"- Closed/dead status leaks in clean active leads: **{report.closed_leaks}**",
        f"- Single-family residential leaks in clean active leads: **{report.residential_leaks}**",
        f"- Same-building / different-suite trade-permit suspects: **{report.suite_mismatch_suspects}**",
        f"- False-positive bid portal URLs: **{report.bad_bid_portals}**",
        f"- Personal email domains in `contractors`: **{report.personal_emails}**",
        f"- Enriched contractors: **{report.contractors_with_phone}** phones · **{report.contractors_with_website}** websites · **{report.contractors_with_email}** bid-desk emails · **{report.contractors_with_portal}** bid portals (of {report.contractors_total})",
        "",
        "### Per-City Active Clean Projects (`signal_check IS NULL`)",
        "| City | Early Bid Window (TDLR) | Missing Trade Permit | New Commercial Permit | Latest Filing |",
        "|---|---:|---:|---:|---|",
    ]
    for c in report.cities:
        latest = c.latest_filed_date.strftime("%Y-%m-%d") if c.latest_filed_date else "-"
        lines.append(
            f"| {c.jurisdiction} | {c.early_tdlr} | {c.missing_trade} | {c.new_commercial} | {latest} |"
        )

    lines.extend([
        "",
        "### Source Freshness",
        "| Source | Cities | Last Rows | Latest Filing | Lag (days) | Status |",
        "|---|---|---:|---|---:|---|",
    ])
    for s in report.sources:
        latest = s.latest_filed_date.strftime("%Y-%m-%d") if s.latest_filed_date else "-"
        lag = str(s.filing_lag_days) if s.filing_lag_days is not None else "-"
        rows_txt = str(s.last_rows) if s.last_rows is not None else "-"
        status_txt = f"WARN ({s.note})" if s.status == "WARN" else "OK"
        lines.append(f"| `{s.source_id}` | {s.jurisdiction} | {rows_txt} | {latest} | {lag} | {status_txt} |")

    if report.warnings:
        lines.extend(["", "### Warnings"])
        for w in report.warnings:
            lines.append(f"- {w}")
    else:
        lines.extend(["", "All automated integrity checks passed with 0 warnings."])

    return "\n".join(lines) + "\n"
