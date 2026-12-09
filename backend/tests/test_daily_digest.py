"""Focused tests for 7:00 AM Daily Digest email rendering."""

from datetime import date

from municipal_intel.adapters.notifications.daily_digest import DigestLead, render_digest_email


def test_render_digest_email_includes_call_and_early_with_contact_and_escapes_html():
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
    assert "1 DFW commercial job to call" in subject
    assert "Retail &lt;Finish Out&gt;" in html_body
    assert "Commerce Construction Co LP" in html_body
    assert 'href="tel:9722323762"' in html_body
    assert "Example Architects" in html_body
    assert "https://minlane.com/feed" in html_body
    assert "Commerce Construction Co LP" in text_body
