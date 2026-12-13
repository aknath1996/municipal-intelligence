"""Focused unit tests for automated metro data-integrity audit logic."""

from datetime import datetime, timezone

from municipal_intel.engine.data_audit import (
    AuditReport,
    CityCoverageSummary,
    evaluate_source_freshness,
    format_audit_markdown,
)


def test_evaluate_source_freshness_flags_stale_direct_feeds_and_allows_cad_lag():
    now = datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)

    fresh = evaluate_source_freshness(
        source_id="tx_dallas_opendata",
        jurisdiction="Dallas",
        is_appraisal_district=False,
        last_rows=9000,
        last_success_at=now,
        last_error=None,
        latest_filed_date=datetime(2026, 12, 11, tzinfo=timezone.utc),
        now=now,
    )
    assert fresh.status == "OK"
    assert fresh.filing_lag_days == 1

    stale_direct = evaluate_source_freshness(
        source_id="tx_arlington_arcgis",
        jurisdiction="Arlington",
        is_appraisal_district=False,
        last_rows=100,
        last_success_at=now,
        last_error=None,
        latest_filed_date=datetime(2026, 11, 20, tzinfo=timezone.utc),
        now=now,
    )
    assert stale_direct.status == "WARN"
    assert "22d old" in stale_direct.note

    cad_expected_lag = evaluate_source_freshness(
        source_id="tx_collin_cad",
        jurisdiction="Plano, Frisco",
        is_appraisal_district=True,
        last_rows=380,
        last_success_at=now,
        last_error=None,
        latest_filed_date=datetime(2026, 10, 20, tzinfo=timezone.utc),
        now=now,
    )
    assert cad_expected_lag.status == "OK"


def test_audit_report_critical_flag_and_markdown_rendering():
    now = datetime(2026, 12, 12, 12, 0, tzinfo=timezone.utc)
    clean = AuditReport(
        checked_at=now,
        sources=[],
        cities=[CityCoverageSummary("Dallas, TX", 10, 20, 0, now)],
        closed_leaks=0,
        suite_mismatch_suspects=2,
        bad_bid_portals=0,
        personal_emails=0,
        contractors_total=100,
        contractors_with_phone=50,
        contractors_with_website=40,
        contractors_with_email=10,
        contractors_with_portal=8,
        warnings=[],
    )
    assert not clean.has_critical_issues
    md = format_audit_markdown(clean)
    assert "Dallas, TX" in md
    assert "All automated integrity checks passed" in md

    broken = AuditReport(
        checked_at=now,
        sources=[],
        cities=[],
        closed_leaks=1,
        suite_mismatch_suspects=0,
        bad_bid_portals=0,
        personal_emails=0,
        contractors_total=100,
        contractors_with_phone=0,
        contractors_with_website=0,
        contractors_with_email=0,
        contractors_with_portal=0,
        warnings=["CRITICAL: 1 clean active project(s) have a closed/dead permit status"],
    )
    assert broken.has_critical_issues
