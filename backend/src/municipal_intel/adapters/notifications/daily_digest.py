"""
7:00 AM Daily Digest email renderer and Resend API sender.

Matches MinLane's Today queue:
  1. Call today (up to 5 verified live building-permit leads)
  2. New early projects (up to 3 TDLR pre-permit registrations)

Uses Resend's REST API over httpx (zero extra dependencies).
"""

from __future__ import annotations

import html
import re
from dataclasses import dataclass
from datetime import date
from typing import Optional

import httpx

RESEND_EMAILS_URL = "https://api.resend.com/emails"
DEFAULT_FROM = "MinLane <digest@minlane.com>"
DEFAULT_REPLY_TO = "admin@minlane.com"
APP_BASE_URL = "https://minlane.com"

_TRADE_LABELS = {
    "COMMERCIAL_HVAC": "HVAC",
    "ELECTRICAL_UPGRADE": "Electrical",
    "PLUMBING": "Plumbing",
}


@dataclass(frozen=True)
class DigestLead:
    bucket: str  # "early" | "call"
    project_id: str
    title: str
    address: str
    jurisdiction: str
    value_usd: Optional[float]
    area_sqft: Optional[float]
    priority: int
    trades: list[str]
    contact_name: Optional[str]
    contact_role: Optional[str]
    contact_phone: Optional[str]
    record_url: Optional[str]
    contact_email: Optional[str] = None
    estimator_name: Optional[str] = None
    bid_portal_url: Optional[str] = None


def _format_size(value_usd: Optional[float], area_sqft: Optional[float]) -> str:
    if value_usd is not None and value_usd > 0:
        if value_usd >= 1_000_000:
            return f"${value_usd / 1_000_000:.1f}M"
        if value_usd >= 1_000:
            return f"${round(value_usd / 1_000):,}K"
        return f"${round(value_usd):,}"
    if area_sqft is not None and area_sqft > 0:
        return f"{round(area_sqft):,} sq ft"
    return ""


def render_digest_email(
    tenant_name: str,
    leads: list[DigestLead],
    today_dfw: date,
) -> tuple[str, str, str]:
    """Return (subject, html_body, text_body) for a tenant's morning digest."""
    early = [l for l in leads if l.bucket == "early"]
    calls = [l for l in leads if l.bucket == "call"]
    date_str = today_dfw.strftime("%b %d")

    if early and calls:
        subject = (
            f"MinLane Today: {len(early)} early bid window{'s' if len(early) != 1 else ''} + "
            f"{len(calls)} DFW call{'s' if len(calls) != 1 else ''} ({date_str})"
        )
    elif early:
        subject = f"MinLane Today: {len(early)} early bid window{'s' if len(early) != 1 else ''} in DFW ({date_str})"
    else:
        subject = f"MinLane Today: {len(calls)} DFW commercial job{'s' if len(calls) != 1 else ''} to call ({date_str})"

    def _render_item_html(item: DigestLead) -> str:
        size = _format_size(item.value_usd, item.area_sqft)
        trades = ", ".join(_TRADE_LABELS.get(t, t) for t in item.trades)
        city = item.jurisdiction.replace(", TX", "")
        meta = " · ".join(p for p in [size, city, f"Open for {trades}" if trades else ""] if p)
        who_parts = []
        if item.contact_name:
            role_txt = f" ({html.escape(item.contact_role)})" if item.contact_role else ""
            who_parts.append(f"<strong>{html.escape(item.contact_name)}</strong>{role_txt}")
        else:
            who_parts.append("No company named yet")
        if item.estimator_name:
            who_parts.append(f"Estimator: <strong>{html.escape(item.estimator_name)}</strong>")
        if item.contact_phone:
            digits = re.sub(r"\D", "", item.contact_phone)
            who_parts.append(
                f'<a href="tel:{digits}" style="color:#047857;font-weight:600;text-decoration:underline;">'
                f"{html.escape(item.contact_phone)}</a>"
            )
        if item.contact_email:
            who_parts.append(
                f'<a href="mailto:{html.escape(item.contact_email)}" style="color:#1d4ed8;font-weight:600;text-decoration:underline;">'
                f"{html.escape(item.contact_email)}</a>"
            )
        if item.bid_portal_url:
            who_parts.append(
                f'<a href="{html.escape(item.bid_portal_url)}" style="color:#1d4ed8;font-weight:600;text-decoration:underline;">'
                "Bid portal</a>"
            )
        who_line = " · ".join(who_parts)
        badge_html = (
            '<span style="display:inline-block;margin-right:6px;padding:2px 7px;border-radius:999px;'
            'background:#e0f2fe;color:#0369a1;font-size:11px;font-weight:700;vertical-align:middle;">'
            "Early Bid Window</span>"
            if item.bucket == "early"
            else ""
        )
        return (
            '<li style="margin:0 0 14px 0;padding:12px 14px;border:1px solid #e2e8f0;border-radius:8px;list-style:none;">'
            f'<div style="font-size:15px;font-weight:600;color:#0f172a;">{badge_html}{html.escape(item.title)}</div>'
            f'<div style="font-size:13px;color:#475569;margin-top:3px;">{html.escape(item.address)} · {html.escape(meta)}</div>'
            f'<div style="font-size:13px;color:#334155;margin-top:5px;">Who: {who_line}</div>'
            "</li>"
        )

    def _render_item_text(item: DigestLead) -> str:
        size = _format_size(item.value_usd, item.area_sqft)
        trades = ", ".join(_TRADE_LABELS.get(t, t) for t in item.trades)
        who = item.contact_name or "No company named yet"
        if item.contact_role and item.contact_name:
            who += f" ({item.contact_role})"
        if item.estimator_name:
            who += f" · Estimator: {item.estimator_name}"
        if item.contact_phone:
            who += f" · {item.contact_phone}"
        if item.contact_email:
            who += f" · {item.contact_email}"
        if item.bid_portal_url:
            who += f" · Bid portal: {item.bid_portal_url}"
        prefix = "[Early Bid Window] " if item.bucket == "early" else ""
        return f"- {prefix}{item.title} ({size or item.jurisdiction})\n  {item.address} | Open for: {trades}\n  Who: {who}"

    sections_html: list[str] = []
    sections_text: list[str] = [f"MinLane Today for {tenant_name} — {today_dfw.strftime('%A, %b %d, %Y')}\n"]

    step = 1
    if early:
        sections_html.append(
            f'<h2 style="font-size:16px;color:#0f172a;margin:18px 0 8px;">{step}. Early Bid Window (Pre-Permit TDLR)</h2>'
            '<p style="font-size:13px;color:#475569;margin:0 0 10px;">Registered before city permitting starts — get on the GC bid list early.</p>'
            f'<ul style="padding:0;margin:0;">{"".join(_render_item_html(i) for i in early)}</ul>'
        )
        sections_text.append(f"{step}. EARLY BID WINDOW (PRE-PERMIT TDLR)\n" + "\n".join(_render_item_text(i) for i in early) + "\n")
        step += 1

    if calls:
        sections_html.append(
            f'<h2 style="font-size:16px;color:#0f172a;margin:20px 0 8px;">{step}. Call today (Active Permits)</h2>'
            '<p style="font-size:13px;color:#475569;margin:0 0 10px;">Active building permits inside typical trade-permit timing.</p>'
            f'<ul style="padding:0;margin:0;">{"".join(_render_item_html(i) for i in calls)}</ul>'
        )
        sections_text.append(f"{step}. CALL TODAY (ACTIVE PERMITS)\n" + "\n".join(_render_item_text(i) for i in calls) + "\n")

    html_body = (
        '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:600px;margin:0 auto;padding:20px;color:#0f172a;">'
        f'<div style="font-size:12px;font-weight:600;color:#1d4ed8;text-transform:uppercase;letter-spacing:.04em;">MinLane · Morning Brief</div>'
        f'<h1 style="font-size:20px;margin:4px 0 4px;">Your calls for {today_dfw.strftime("%A, %b %d")}</h1>'
        f'<p style="font-size:13px;color:#475569;margin:0 0 16px;">Prepared for {html.escape(tenant_name)}</p>'
        f'{"".join(sections_html)}'
        '<div style="margin:22px 0;">'
        f'<a href="{APP_BASE_URL}/feed" style="display:inline-block;background:#1d4ed8;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;">Open Today on MinLane</a>'
        "</div>"
        '<p style="font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:12px;">'
        'Leads are compiled from public DFW municipal permit records and Texas TDLR registrations. Verify independently before bidding. '
        f'<a href="{APP_BASE_URL}/data-limitations" style="color:#475569;">Data limitations</a> · '
        f'<a href="{APP_BASE_URL}/settings" style="color:#475569;">Settings</a>'
        "</p></div>"
    )

    sections_text.append(f"Open Today on MinLane: {APP_BASE_URL}/feed\n")
    return subject, html_body, "\n".join(sections_text)


def send_via_resend(
    *,
    api_key: str,
    to_email: str,
    subject: str,
    html_body: str,
    text_body: str,
    from_addr: str = DEFAULT_FROM,
    reply_to: str = DEFAULT_REPLY_TO,
    client: Optional[httpx.Client] = None,
) -> str:
    """Send one email via Resend REST API and return the provider message ID."""
    owns = client is None
    sess = client or httpx.Client(timeout=20.0)
    try:
        r = sess.post(
            RESEND_EMAILS_URL,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json={
                "from": from_addr,
                "to": [to_email],
                "reply_to": reply_to,
                "subject": subject,
                "html": html_body,
                "text": text_body,
            },
        )
        r.raise_for_status()
        data = r.json()
        return str(data.get("id") or "")
    finally:
        if owns:
            sess.close()
