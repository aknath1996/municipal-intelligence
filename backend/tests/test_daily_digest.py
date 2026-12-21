"""Focused tests for 7:00 AM Daily Digest email rendering."""

from datetime import date

from municipal_intel.adapters.notifications.daily_digest import (
    DigestLead,
    RadarLead,
    render_digest_email,
    render_monday_radar_email,
    render_trial_ended_email,
)


def test_render_digest_email_puts_early_bid_window_first_and_renders_bid_desk_contacts():
    leads = [
        DigestLead(
            bucket="call",
            project_id="p1",
            title="Retail <Finish Out>",
            address="9401 Hemphill St",
            jurisdiction="Fort Worth, TX",
            value_usd=450_000,
            area_sqft=None,
            priority=92,
            trades=["COMMERCIAL_HVAC", "ELECTRICAL_UPGRADE"],
            contact_name="Commerce Construction Co LP",
            contact_role="Building contractor",
            contact_phone="(972) 232-3762",
            contact_email="bids@commerceconst.com",
            estimator_name="Sarah Lee",
            bid_portal_url="https://commerceconst.com/subcontractors",
            record_url="https://aca-prod.accela.com/CFW/Cap/CapDetail.aspx?capID1=1",
        ),
        DigestLead(
            bucket="early",
            project_id="p2",
            title="Medical Plaza",
            address="100 Main St",
            jurisdiction="Dallas, TX",
            value_usd=2_500_000,
            area_sqft=None,
            priority=85,
            trades=["PLUMBING"],
            contact_name="Example Architects",
            contact_role="Design firm",
            contact_phone=None,
            record_url=None,
        ),
    ]
    subject, html_body, text_body = render_digest_email("Acme Mechanical", leads, date(2026, 12, 9))
    assert "1 early bid window + 1 Texas call" in subject
    assert html_body.index("Early Bid Window (Pre-Permit TDLR)") < html_body.index("Call today (Active Permits)")
    assert text_body.index("1. EARLY BID WINDOW (PRE-PERMIT TDLR)") < text_body.index("2. CALL TODAY (ACTIVE PERMITS)")
    assert "Retail &lt;Finish Out&gt;" in html_body
    assert "Commerce Construction Co LP" in html_body
    assert "Sarah Lee" in html_body
    assert 'href="tel:9722323762"' in html_body
    assert 'href="mailto:bids@commerceconst.com"' in html_body
    assert 'href="https://commerceconst.com/subcontractors"' in html_body
    assert "Example Architects" in html_body
    assert "https://minlane.com/feed" in html_body
    assert "https://minlane.com/unsubscribe" in html_body
    assert "bids@commerceconst.com" in text_body
    assert "Unsubscribe:" in text_body


def test_render_trial_ended_and_monday_radar_emails():
    subj, html_body, text_body = render_trial_ended_email("Acme HVAC", recipient_email="boss@acmehvac.com")
    assert "Free Monday Radar" in subj
    assert "$119/mo" in html_body
    assert "https://minlane.com/unsubscribe?email=boss%40acmehvac.com" in html_body
    assert "$119/mo" in text_body

    radar_leads = [
        RadarLead(
            project_id="dallas_tx:100 main st",
            title="Legacy West Restaurant Finish-Out",
            jurisdiction="Dallas, TX",
            value_usd=1_400_000,
            area_sqft=8_200,
            stage="EARLY_TDLR_REGISTRATION",
            priority=92,
            trades=["COMMERCIAL_HVAC", "PLUMBING"],
        )
    ]
    r_subj, r_html, r_text = render_monday_radar_email(
        "estimator@acmehvac.com",
        radar_leads,
        date(2026, 12, 14),
        stripe_unlock_base_url="https://buy.stripe.com/test_19unlock",
    )
    assert "Texas Weekly Radar" in r_subj
    assert "Unlock This GC Contact ($19)" in r_html
    assert "client_reference_id=" in r_html
    assert "https://minlane.com/unsubscribe?email=estimator%40acmehvac.com" in r_html
    assert "Masked" in r_text
    assert "Unsubscribe:" in r_text

    # When Stripe link is not configured, fall back to free trial sign-up instead of a broken $19 button.
    _, no_stripe_html, _ = render_monday_radar_email("estimator@acmehvac.com", radar_leads, date(2026, 12, 14))
    assert "Unlock in 7-Day Free Trial" in no_stripe_html
    assert "$19" not in no_stripe_html
