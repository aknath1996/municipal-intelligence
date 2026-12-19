"""Focused tests for the two-tier website bid-desk and domain-gated estimator hydrator."""

import httpx

from municipal_intel.adapters.hydrators.bid_desk import (
    extract_registered_domain,
    lookup_apollo_estimator,
    lookup_hunter_estimator,
    lookup_website_bid_desk,
)


def test_extract_registered_domain_normalizes_and_rejects_personal_domains():
    assert extract_registered_domain("https://www.AcmeBuilders.com/contact") == "acmebuilders.com"
    assert extract_registered_domain("http://sub.acmebuilders.com") == "sub.acmebuilders.com"
    assert extract_registered_domain("https://gmail.com") is None
    assert extract_registered_domain("") is None


def test_lookup_website_bid_desk_extracts_same_domain_bid_email_portal_and_phone():
    home_html = """
    <html><body>
      <a href="/subcontractors">Subcontractor Bidding</a>
      <a href="https://other-vendor.com/bids">External</a>
      <p>Personal: boss@gmail.com | Unrelated: sales@other.com</p>
    </body></html>
    """
    sub_html = """
    <html><body>
      <h1>Subcontractors &amp; Preconstruction</h1>
      <p>Send trade quotes to <a href="mailto:bids@acmebuilders.com">bids@acmebuilders.com</a></p>
      <p>Estimating Desk: (214) 555-0199</p>
    </body></html>
    """

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path in ("", "/"):
            return httpx.Response(200, text=home_html, headers={"content-type": "text/html"})
        if request.url.path == "/subcontractors":
            return httpx.Response(200, text=sub_html, headers={"content-type": "text/html"})
        return httpx.Response(404)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        hit = lookup_website_bid_desk("https://www.acmebuilders.com", client=client)

    assert hit is not None
    assert hit.estimating_email == "bids@acmebuilders.com"
    assert hit.estimating_phone == "(214) 555-0199"
    assert hit.bid_portal_url == "https://www.acmebuilders.com/subcontractors"
    assert hit.source == "website"


def test_lookup_website_bid_desk_rejects_dated_blog_post_bid_portal_urls():
    home_html = """
    <html><body>
      <a href="/2022/06/30/fort-worth-magazine-selected-subcontractor/">Selected Subcontractor Award</a>
    </body></html>
    """

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text=home_html, headers={"content-type": "text/html"})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        hit = lookup_website_bid_desk("https://www.acmebuilders.com", client=client)

    assert hit is None or hit.bid_portal_url is None


def test_lookup_hunter_estimator_requires_verified_same_domain_match():
    payload = {
        "data": {
            "emails": [
                {
                    "value": "unverified@acmebuilders.com",
                    "position": "Chief Estimator",
                    "first_name": "Bad",
                    "last_name": "Match",
                    "confidence": 40,
                    "verification": {"status": "unknown"},
                },
                {
                    "value": "sarah.lee@acmebuilders.com",
                    "position": "Chief Estimator",
                    "first_name": "Sarah",
                    "last_name": "Lee",
                    "phone_number": "2145550142",
                    "confidence": 96,
                    "verification": {"status": "valid"},
                },
            ]
        }
    }

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.params["domain"] == "acmebuilders.com"
        return httpx.Response(200, json=payload)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        hit = lookup_hunter_estimator("https://acmebuilders.com", "test-key", client=client)

    assert hit is not None
    assert hit.estimating_email == "sarah.lee@acmebuilders.com"
    assert hit.estimator_name == "Sarah Lee"
    assert hit.estimator_title == "Chief Estimator"
    assert hit.estimating_phone == "(214) 555-0142"
    assert hit.source == "hunter"


def test_lookup_apollo_estimator_rejects_unverified_and_off_domain():
    payload = {
        "people": [
            {"email": "x@gmail.com", "email_status": "verified", "title": "Chief Estimator", "name": "Gmail User"},
            {"email": "guess@acmebuilders.com", "email_status": "guessed", "title": "Chief Estimator", "name": "Guess"},
            {
                "email": "mike.chen@acmebuilders.com",
                "email_status": "verified",
                "title": "Preconstruction Manager",
                "name": "Mike Chen",
            },
        ]
    }

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=payload)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        hit = lookup_apollo_estimator("https://www.acmebuilders.com", "apollo-key", client=client)

    assert hit is not None
    assert hit.estimating_email == "mike.chen@acmebuilders.com"
    assert hit.estimator_name == "Mike Chen"
    assert hit.estimator_title == "Preconstruction Manager"
    assert hit.source == "apollo"


def test_lookup_website_bid_desk_rejects_false_positive_non_bidding_links():
    home_html = """
    <html><body>
      <a href="/vendor-ach-payment-enrollment-form/">Vendor ACH Payment</a>
      <a href="/get-a-free-estimate">Get a Free Estimate</a>
      <a href="/insights/video/building-relationships-february-vendor-fair-2025/">Vendor Fair Video</a>
      <a href="/expertise/">Expertise &amp; Preconstruction</a>
    </body></html>
    """

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, text=home_html, headers={"content-type": "text/html"})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        hit = lookup_website_bid_desk("https://www.acmebuilders.com", client=client)

    assert hit is None
