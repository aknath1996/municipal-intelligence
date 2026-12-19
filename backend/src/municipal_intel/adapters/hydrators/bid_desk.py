"""
Two-tier business bid-desk & estimator contact hydrator for cached contractors.

Strict data-integrity rules:
  - Requires an already-verified `business_website` on the contractor record
    (from Google Places) so we never attach another company's contact info.
  - Tier 1 (free, high-trust): fetches the company's own homepage and up to 3
    same-domain bid/subcontractor/preconstruction/contact pages to extract:
      * A same-domain business bid-desk email (bids@, estimating@, precon@, etc.)
      * A dedicated subcontractor / bid-portal URL on the same domain
      * An estimating/preconstruction phone line if explicitly shown nearby
  - Tier 2 (optional B2B API fallback when HUNTER_API_KEY or APOLLO_API_KEY is
    configured): queries strictly by the verified website domain for a Chief
    Estimator / Preconstruction Manager / Senior Estimator with a verified
    work email on that exact domain. Never guesses emails or stores personal
    email domains (gmail/yahoo/outlook/icloud).
"""

from __future__ import annotations

import html as html_lib
import re
from dataclasses import dataclass
from typing import Optional
from urllib.parse import urljoin, urlparse

import httpx

from municipal_intel.adapters.hydrators.tdlr_licenses import format_us_phone

USER_AGENT = "MinLane/1.0 (+https://minlane.com)"

# Personal / free webmail domains are never accepted as a business bid desk.
_PERSONAL_EMAIL_DOMAINS = frozenset({
    "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "outlook.com",
    "hotmail.com", "live.com", "msn.com", "icloud.com", "me.com", "aol.com",
    "protonmail.com", "proton.me", "comcast.net", "att.net", "sbcglobal.net",
})

# Ranked email local-part prefixes (lower index = higher priority for trade bids).
_BID_EMAIL_PREFIXES: tuple[str, ...] = (
    "bids",
    "bid",
    "estimating",
    "estimator",
    "estimators",
    "precon",
    "preconstruction",
    "bidding",
    "quotes",
    "subcontractors",
    "subs",
    "planroom",
    "rfp",
    "rfq",
    "proposals",
    "projects",
    "info",
    "contact",
)

# High-precision commercial bid-portal link matcher (avoids consumer "free estimate",
# ACH/vendor payment forms, blog/video posts, and generic marketing pages).
_BID_LINK_RE = re.compile(
    r"(?:subcontract|trade-?partner|plan-?room|bid-?desk|bid-?room|projects-for-bid|"
    r"current-?bids|open-?bids|bidding|prequal|pre-?qual|preconstruction|pre-?con|invite-?to-?bid)",
    re.IGNORECASE,
)
_BID_LINK_EXCLUDE_RE = re.compile(
    r"(?:free-?estimate|request-?an?-?estimate|get-?a-?quote|ach|payment|billing|invoice|"
    r"blog|news|insights|video|careers|jobs|privacy|terms|vendor-?fair|/20[0-9]{2}/[0-9]{2}/|/expertise/?$|/services/?$)",
    re.IGNORECASE,
)
_CONTACT_LINK_RE = re.compile(r"(?:contact|about|team|leadership)", re.IGNORECASE)

_HREF_RE = re.compile(r"""<a\b[^>]*\bhref\s*=\s*["']([^"'#]+)["'][^>]*>(.*?)</a>""", re.IGNORECASE | re.DOTALL)
_MAILTO_RE = re.compile(r"""mailto:([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})""", re.IGNORECASE)
_EMAIL_RE = re.compile(r"""\b([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})\b""", re.IGNORECASE)
_ESTIMATING_PHONE_RE = re.compile(
    r"""(?:estimat\w*|precon\w*|bid\s*desk|subcontract\w*).{0,120}?(?:\+?1[-.\s]?)?\(?(\d{3})\)?[-.\s]?(\d{3})[-.\s]?(\d{4})""",
    re.IGNORECASE | re.DOTALL,
)
_TAG_RE = re.compile(r"<[^>]+>")

# Estimator titles accepted from verified B2B domain lookups.
_ESTIMATOR_TITLE_RE = re.compile(
    r"\b(?:chief\s+estimator|preconstruction|pre-construction|director\s+of\s+estimating|"
    r"vp\s+of\s+estimating|senior\s+estimator|lead\s+estimator|estimating\s+manager|"
    r"estimating\s+director|estimator|bid\s+coordinator)\b",
    re.IGNORECASE,
)

HUNTER_DOMAIN_SEARCH_URL = "https://api.hunter.io/v2/domain-search"
APOLLO_PEOPLE_SEARCH_URL = "https://api.apollo.io/v1/mixed_people/search"


@dataclass(frozen=True)
class BidDeskMatch:
    estimating_email: Optional[str] = None
    estimating_phone: Optional[str] = None
    estimator_name: Optional[str] = None
    estimator_title: Optional[str] = None
    bid_portal_url: Optional[str] = None
    source: str = "website"

    def has_any(self) -> bool:
        return bool(
            self.estimating_email
            or self.estimating_phone
            or self.estimator_name
            or self.bid_portal_url
        )


def extract_registered_domain(website_url: Optional[str]) -> Optional[str]:
    """Return normalized lowercase host without leading 'www.', or None."""
    if not website_url:
        return None
    raw = website_url.strip()
    if not raw.startswith(("http://", "https://")):
        raw = f"https://{raw}"
    host = (urlparse(raw).hostname or "").strip().lower()
    if host.startswith("www."):
        host = host[4:]
    if not host or "." not in host or host in _PERSONAL_EMAIL_DOMAINS:
        return None
    return host


def _email_matches_domain(email: str, domain: str) -> bool:
    parts = email.strip().lower().split("@")
    if len(parts) != 2:
        return False
    local, edom = parts
    if not local or edom in _PERSONAL_EMAIL_DOMAINS:
        return False
    return edom == domain or edom.endswith(f".{domain}")


def _rank_bid_email(email: str) -> tuple[int, str]:
    local = email.split("@", 1)[0].lower()
    for idx, prefix in enumerate(_BID_EMAIL_PREFIXES):
        if local == prefix or local.startswith(f"{prefix}.") or local.startswith(f"{prefix}_") or local.startswith(f"{prefix}-"):
            return (idx, email.lower())
    return (len(_BID_EMAIL_PREFIXES) + 10, email.lower())


def _extract_same_domain_emails(html_text: str, domain: str) -> list[str]:
    found: set[str] = set()
    for match in _MAILTO_RE.findall(html_text):
        cleaned = match.strip().rstrip(".,;:")
        if _email_matches_domain(cleaned, domain):
            found.add(cleaned.lower())
    plain = html_lib.unescape(_TAG_RE.sub(" ", html_text))
    for match in _EMAIL_RE.findall(plain):
        cleaned = match.strip().rstrip(".,;:")
        if _email_matches_domain(cleaned, domain):
            found.add(cleaned.lower())
    return sorted(found, key=_rank_bid_email)


def _discover_internal_links(html_text: str, base_url: str, domain: str) -> tuple[Optional[str], list[str]]:
    """
    Return (best_bid_portal_url, up_to_3_urls_to_fetch) strictly on `domain`.
    """
    bid_urls: list[str] = []
    contact_urls: list[str] = []
    seen: set[str] = {base_url.rstrip("/")}

    for href, inner in _HREF_RE.findall(html_text):
        href = href.strip()
        if not href or href.startswith(("mailto:", "tel:", "javascript:")):
            continue
        resolved = urljoin(base_url, href).split("#", 1)[0]
        parsed = urlparse(resolved)
        if parsed.scheme not in ("http", "https"):
            continue
        link_domain = extract_registered_domain(resolved)
        if link_domain != domain:
            continue
        norm = resolved.rstrip("/")
        if norm in seen:
            continue
        # Skip binary files / assets.
        if re.search(r"\.(?:pdf|jpg|jpeg|png|gif|svg|webp|zip|doc|docx|xls|xlsx|css|js)$", parsed.path, re.I):
            continue
        label = " ".join(_TAG_RE.sub(" ", html_lib.unescape(inner)).split())
        haystack = f"{parsed.path} {label}"
        if _BID_LINK_EXCLUDE_RE.search(parsed.path) or _BID_LINK_EXCLUDE_RE.search(label):
            continue
        if _BID_LINK_RE.search(parsed.path) or _BID_LINK_RE.search(label):
            seen.add(norm)
            bid_urls.append(resolved)
        elif _CONTACT_LINK_RE.search(haystack):
            seen.add(norm)
            contact_urls.append(resolved)

    bid_portal = bid_urls[0] if bid_urls else None
    to_fetch = (bid_urls[:2] + contact_urls[:2])[:3]
    return bid_portal, to_fetch


def _extract_estimating_phone(html_text: str) -> Optional[str]:
    plain = " ".join(html_lib.unescape(_TAG_RE.sub(" ", html_text)).split())
    m = _ESTIMATING_PHONE_RE.search(plain)
    if not m:
        return None
    return format_us_phone("".join(m.groups()))


def lookup_website_bid_desk(
    website_url: str,
    *,
    client: Optional[httpx.Client] = None,
) -> Optional[BidDeskMatch]:
    """
    Tier 1: Inspect a contractor's verified website homepage + up to 3 internal
    bid/subcontractor/contact pages for a same-domain bid-desk email, bid portal
    URL, and estimating phone line.
    """
    domain = extract_registered_domain(website_url)
    if not domain:
        return None

    start_url = website_url.strip()
    if not start_url.startswith(("http://", "https://")):
        start_url = f"https://{start_url}"

    owns = client is None
    sess = client or httpx.Client(
        timeout=10.0,
        follow_redirects=True,
        headers={"User-Agent": USER_AGENT},
    )
    try:
        try:
            resp = sess.get(start_url)
        except httpx.HTTPError:
            return None
        if resp.status_code != 200 or "text/html" not in (resp.headers.get("content-type") or "").lower():
            return None

        home_html = resp.text[:400_000]
        final_base = str(resp.url)
        bid_portal_url, subpages = _discover_internal_links(home_html, final_base, domain)

        emails = _extract_same_domain_emails(home_html, domain)
        est_phone = _extract_estimating_phone(home_html)

        for sub_url in subpages:
            # Stop early if we already found a high-signal bid/estimating email and phone.
            if emails and _rank_bid_email(emails[0])[0] < 10 and est_phone:
                break
            try:
                sub_resp = sess.get(sub_url)
            except httpx.HTTPError:
                continue
            if sub_resp.status_code != 200 or "text/html" not in (sub_resp.headers.get("content-type") or "").lower():
                continue
            sub_html = sub_resp.text[:400_000]
            sub_emails = _extract_same_domain_emails(sub_html, domain)
            emails = sorted(set(emails) | set(sub_emails), key=_rank_bid_email)
            if not est_phone:
                est_phone = _extract_estimating_phone(sub_html)

        # Only keep a top email if it's a recognized business/bid-desk inbox (avoid random staff emails on homepage).
        best_email: Optional[str] = None
        if emails:
            rank, candidate = _rank_bid_email(emails[0])
            if rank < len(_BID_EMAIL_PREFIXES):
                best_email = candidate

        match = BidDeskMatch(
            estimating_email=best_email,
            estimating_phone=est_phone,
            bid_portal_url=bid_portal_url,
            source="website",
        )
        return match if match.has_any() else None
    finally:
        if owns:
            sess.close()


def lookup_hunter_estimator(
    website_url: str,
    api_key: str,
    *,
    client: Optional[httpx.Client] = None,
) -> Optional[BidDeskMatch]:
    """
    Tier 2a: Optional Hunter.io domain search gated strictly by verified website
    domain. Only accepts verified work emails (valid status or confidence >= 90)
    with an estimating/preconstruction title or a bid-desk mailbox.
    """
    domain = extract_registered_domain(website_url)
    if not domain or not api_key:
        return None

    owns = client is None
    sess = client or httpx.Client(timeout=15.0)
    try:
        try:
            r = sess.get(
                HUNTER_DOMAIN_SEARCH_URL,
                params={"domain": domain, "api_key": api_key, "limit": 20},
            )
        except httpx.HTTPError:
            return None
        if r.status_code != 200:
            return None
        emails_data = ((r.json() or {}).get("data") or {}).get("emails") or []

        best_person: Optional[BidDeskMatch] = None
        best_generic: Optional[BidDeskMatch] = None

        for entry in emails_data:
            value = (entry.get("value") or "").strip().lower()
            if not _email_matches_domain(value, domain):
                continue
            ver_status = ((entry.get("verification") or {}).get("status") or "").lower()
            confidence = int(entry.get("confidence") or 0)
            if ver_status != "valid" and confidence < 90:
                continue

            position = (entry.get("position") or "").strip()
            first = (entry.get("first_name") or "").strip()
            last = (entry.get("last_name") or "").strip()
            full_name = " ".join(p for p in (first, last) if p) or None
            phone = format_us_phone(entry.get("phone_number"))

            if position and _ESTIMATOR_TITLE_RE.search(position):
                best_person = BidDeskMatch(
                    estimating_email=value,
                    estimating_phone=phone,
                    estimator_name=full_name,
                    estimator_title=position,
                    source="hunter",
                )
                break

            rank, _ = _rank_bid_email(value)
            if rank < 10 and best_generic is None:
                best_generic = BidDeskMatch(
                    estimating_email=value,
                    estimating_phone=phone,
                    source="hunter",
                )

        return best_person or best_generic
    finally:
        if owns:
            sess.close()


def lookup_apollo_estimator(
    website_url: str,
    api_key: str,
    *,
    client: Optional[httpx.Client] = None,
) -> Optional[BidDeskMatch]:
    """
    Tier 2b: Optional Apollo.io people search gated strictly by verified website
    domain + estimator/preconstruction titles + verified work email status.
    """
    domain = extract_registered_domain(website_url)
    if not domain or not api_key:
        return None

    owns = client is None
    sess = client or httpx.Client(timeout=15.0)
    try:
        payload = {
            "q_organization_domains": [domain],
            "person_titles": [
                "Chief Estimator",
                "Preconstruction Manager",
                "Preconstruction Director",
                "Director of Estimating",
                "Senior Estimator",
                "Estimator",
            ],
            "per_page": 5,
        }
        try:
            r = sess.post(
                APOLLO_PEOPLE_SEARCH_URL,
                json=payload,
                headers={"X-Api-Key": api_key, "Content-Type": "application/json"},
            )
        except httpx.HTTPError:
            return None
        if r.status_code != 200:
            return None
        people = (r.json() or {}).get("people") or []
        for person in people:
            email = (person.get("email") or "").strip().lower()
            status = (person.get("email_status") or "").strip().lower()
            title = (person.get("title") or "").strip()
            name = (person.get("name") or "").strip() or None
            if status != "verified" or not _email_matches_domain(email, domain):
                continue
            if title and not _ESTIMATOR_TITLE_RE.search(title):
                continue
            return BidDeskMatch(
                estimating_email=email,
                estimator_name=name,
                estimator_title=title or None,
                source="apollo",
            )
        return None
    finally:
        if owns:
            sess.close()
