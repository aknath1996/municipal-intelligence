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


_DALLAS_LOC_SCOPE_RE = re.compile(r"^Location\s+Address\s*:.*?\bScope\s+of\s+Work\s*:\s*", re.IGNORECASE)
_DALLAS_EMPTY_LOC_RE = re.compile(r"^Location\s+Address\s*:\s*$", re.IGNORECASE)
_DALLAS_ROUTING_RE = re.compile(
    r"^(?:[^\w(]+|in\s+person\b|q\s*-?\s*team(?:\s+(?:meeting|inhouse|in\s*house|project|review|qr|migrated))?\b|"
    r"meeting\b|tbd\b|(?:zo|bc|bu|mcr|dsst)\b|expedited?\b|standard\s+review\b|project\s+name\b)+\s*",
    re.IGNORECASE,
)


def clean_digest_title(raw: Optional[str], fallback: str) -> str:
    """Strip DallasNow routing prefixes & Location Address boilerplate so email matches Today."""
    text = " ".join((raw or "").split()).strip()
    for _ in range(4):
        prev = text
        text = _DALLAS_ROUTING_RE.sub("", text).strip()
        text = _DALLAS_LOC_SCOPE_RE.sub("", text).strip()
        if text == prev:
            break
    if not text or _DALLAS_EMPTY_LOC_RE.match(text) or len(text) < 4:
        return fallback
    return text[0].upper() + text[1:]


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


def unsubscribe_url_for(recipient_email: Optional[str] = None) -> str:
    from urllib.parse import quote

    if recipient_email and recipient_email.strip():
        return f"{APP_BASE_URL}/unsubscribe?email={quote(recipient_email.strip().lower(), safe='')}"
    return f"{APP_BASE_URL}/unsubscribe"


def render_digest_email(
    tenant_name: str,
    leads: list[DigestLead],
    today_dfw: date,
    *,
    recipient_email: Optional[str] = None,
) -> tuple[str, str, str]:
    """Return (subject, html_body, text_body) for a tenant's morning digest."""
    early = [l for l in leads if l.bucket == "early"]
    calls = [l for l in leads if l.bucket == "call"]
    date_str = today_dfw.strftime("%b %d")

    if early and calls:
        subject = (
            f"MinLane Today: {len(early)} early bid window{'s' if len(early) != 1 else ''} + "
            f"{len(calls)} Texas call{'s' if len(calls) != 1 else ''} ({date_str})"
        )
    elif early:
        subject = f"MinLane Today: {len(early)} early bid window{'s' if len(early) != 1 else ''} in Texas ({date_str})"
    else:
        subject = f"MinLane Today: {len(calls)} Texas commercial job{'s' if len(calls) != 1 else ''} to call ({date_str})"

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

    unsub_url = unsubscribe_url_for(recipient_email)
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
        'Leads are compiled from public Texas municipal permit records and Texas TDLR registrations. Verify independently before bidding. '
        f'<a href="{APP_BASE_URL}/data-limitations" style="color:#475569;">Data limitations</a> · '
        f'<a href="{APP_BASE_URL}/settings" style="color:#475569;">Settings</a> · '
        f'<a href="{html.escape(unsub_url)}" style="color:#475569;">Unsubscribe</a>'
        "</p></div>"
    )

    sections_text.append(f"Open Today on MinLane: {APP_BASE_URL}/feed")
    sections_text.append(f"Unsubscribe: {unsub_url}\n")
    return subject, html_body, "\n".join(sections_text)


@dataclass(frozen=True)
class RadarLead:
    project_id: str
    title: str
    jurisdiction: str
    value_usd: Optional[float]
    area_sqft: Optional[float]
    stage: str
    priority: int
    trades: list[str]


def render_trial_ended_email(
    tenant_name: str,
    *,
    recipient_email: Optional[str] = None,
) -> tuple[str, str, str]:
    """Automated transition email when a 7-day trial moves to Free Monday Radar."""
    unsub_url = unsubscribe_url_for(recipient_email)
    subject = "Your 7-day MinLane trial ended — you're now on Free Monday Radar"
    html_body = (
        '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:600px;margin:0 auto;padding:20px;color:#0f172a;">'
        '<div style="font-size:12px;font-weight:600;color:#1d4ed8;text-transform:uppercase;letter-spacing:.04em;">MinLane · Account Update</div>'
        '<h1 style="font-size:20px;margin:8px 0 10px;">Your 7-day trial ended — you\'re now on Free Monday Radar</h1>'
        f'<p style="font-size:14px;color:#334155;line-height:1.5;">Hi {html.escape(tenant_name)},</p>'
        '<p style="font-size:14px;color:#334155;line-height:1.5;">'
        'Your 7-day trial ended—you\'re now on our <strong>Free Monday Radar</strong>. '
        'We never charge you without asking. You\'ll receive a weekly preview of the top 3 Texas commercial projects every Monday at 7:00 AM '
        '<em>(project summaries only — GC &amp; design firm contacts are locked until you upgrade)</em>.'
        '</p>'
        '<p style="font-size:14px;color:#334155;line-height:1.5;">'
        'Upgrade anytime for <strong>$119/mo</strong> (month-to-month, cancel in 1 click) to keep daily 7:00 AM alerts and full GC &amp; design firm contacts.'
        '</p>'
        '<div style="margin:22px 0;">'
        f'<a href="{APP_BASE_URL}/settings" style="display:inline-block;background:#1d4ed8;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;">Upgrade for $119/mo</a>'
        '</div>'
        '<p style="font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:12px;">'
        f'Don\'t want Monday Radar emails? <a href="{html.escape(unsub_url)}" style="color:#475569;">Unsubscribe</a>'
        '</p></div>'
    )
    text_body = (
        f"Hi {tenant_name},\n\n"
        "Your 7-day trial ended—you're now on our Free Monday Radar. "
        "Upgrade anytime for $119/mo to keep daily 7:00 AM alerts and full GC & design firm contacts.\n\n"
        f"Upgrade: {APP_BASE_URL}/settings\n"
        f"Unsubscribe: {unsub_url}\n"
    )
    return subject, html_body, text_body


def render_monday_radar_email(
    recipient_email: str,
    leads: list[RadarLead],
    today_dfw: date,
    *,
    stripe_unlock_base_url: Optional[str] = None,
) -> tuple[str, str, str]:
    """
    Monday 7:00 AM Free Radar email for free_weekly subscribers.
    Masks GC name, phone, and email. Links to the $19 Stripe Payment Link only
    when `stripe_unlock_base_url` is configured; otherwise links to free trial sign-up.
    """
    from urllib.parse import quote

    date_str = today_dfw.strftime("%b %d")
    subject = f"Texas Weekly Radar: Top {len(leads)} commercial builds ({date_str})"
    user_key = re.sub(r"[^a-zA-Z0-9_-]+", "_", recipient_email.strip().lower()).strip("_")[:48] or "radar"
    unsub_url = unsubscribe_url_for(recipient_email)

    def _cta_for(project_id: str) -> tuple[str, str]:
        if stripe_unlock_base_url:
            sep = "&" if "?" in stripe_unlock_base_url else "?"
            ref = quote(f"{user_key}_{project_id}", safe="")
            return f"{stripe_unlock_base_url}{sep}client_reference_id={ref}", "Unlock This GC Contact ($19)"
        return f"{APP_BASE_URL}/sign-up", "Unlock in 7-Day Free Trial"

    items_html: list[str] = []
    items_text: list[str] = []
    for item in leads:
        size = _format_size(item.value_usd, item.area_sqft)
        trades = ", ".join(_TRADE_LABELS.get(t, t) for t in item.trades)
        city = item.jurisdiction.replace(", TX", "")
        meta = " · ".join(p for p in [size, city, f"Open for {trades}" if trades else ""] if p)
        unlock_href, unlock_label = _cta_for(item.project_id)
        badge = (
            '<span style="display:inline-block;margin-right:6px;padding:2px 7px;border-radius:999px;'
            'background:#e0f2fe;color:#0369a1;font-size:11px;font-weight:700;">Early Bid Window</span>'
            if item.stage == "EARLY_TDLR_REGISTRATION"
            else ""
        )
        items_html.append(
            '<li style="margin:0 0 14px 0;padding:12px 14px;border:1px solid #e2e8f0;border-radius:8px;list-style:none;">'
            f'<div style="font-size:15px;font-weight:600;color:#0f172a;">{badge}{html.escape(item.title)}</div>'
            f'<div style="font-size:13px;color:#475569;margin-top:3px;">{html.escape(meta)}</div>'
            '<div style="font-size:13px;color:#64748b;margin-top:6px;">'
            'GC &amp; Contact: <span style="background:#e2e8f0;color:#64748b;padding:1px 6px;border-radius:4px;">████████ Builders LLC · (214) ███-████</span>'
            '</div>'
            f'<div style="margin-top:8px;"><a href="{html.escape(unlock_href)}" style="display:inline-block;background:#0f172a;color:#ffffff;padding:6px 12px;border-radius:6px;text-decoration:none;font-size:12px;font-weight:600;">{html.escape(unlock_label)}</a></div>'
            '</li>'
        )
        items_text.append(
            f"- {item.title} ({meta})\n  GC & Contact: [Masked]\n  {unlock_label}: {unlock_href}"
        )

    intro_copy = (
        "Unlock any single GC contact for $19, or start a free 7-day trial for daily 7:00 AM calls and full GC contacts ($119/mo after trial)."
        if stripe_unlock_base_url
        else "Start a free 7-day trial (no card required) to see full GC office phones, websites, and bid portals every morning at 7:00 AM."
    )
    html_body = (
        '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:600px;margin:0 auto;padding:20px;color:#0f172a;">'
        '<div style="font-size:12px;font-weight:600;color:#1d4ed8;text-transform:uppercase;letter-spacing:.04em;">MinLane · Free Monday Radar</div>'
        f'<h1 style="font-size:20px;margin:4px 0 4px;">Top {len(leads)} Texas commercial builds this week</h1>'
        f'<p style="font-size:13px;color:#475569;margin:0 0 16px;">{html.escape(intro_copy)}</p>'
        f'<ul style="padding:0;margin:0;">{"".join(items_html)}</ul>'
        '<div style="margin:22px 0;">'
        f'<a href="{APP_BASE_URL}/sign-up" style="display:inline-block;background:#1d4ed8;color:#ffffff;padding:10px 18px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;">Start Free 7-Day Trial ($119/mo after)</a>'
        '</div>'
        '<p style="font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:12px;">'
        'Leads are compiled from public Texas municipal permit records and Texas TDLR registrations. Verify independently before bidding. '
        f'<a href="{APP_BASE_URL}/data-limitations" style="color:#475569;">Data limitations</a> · '
        f'<a href="{html.escape(unsub_url)}" style="color:#475569;">Unsubscribe</a>'
        '</p></div>'
    )
    text_body = (
        f"Texas Weekly Radar — {today_dfw.strftime('%A, %b %d, %Y')}\n\n"
        + "\n".join(items_text)
        + f"\n\nStart a free 7-day trial at {APP_BASE_URL}/sign-up\n"
        + f"Unsubscribe: {unsub_url}\n"
    )
    return subject, html_body, text_body


@dataclass(frozen=True)
class HotAlertLead:
    project_id: str
    title: str
    address: str
    jurisdiction: str
    value_usd: Optional[float]
    area_sqft: Optional[float]
    priority: int
    trades: list[str]
    contact_name: Optional[str]
    contact_phone: Optional[str]
    record_url: Optional[str]


def render_hot_alert_email(
    tenant_name: str,
    leads: list[HotAlertLead],
) -> tuple[str, str, str]:
    """Return (subject, html_body, text_body) for a hot-lead alert email."""
    count = len(leads)
    if count == 1:
        subject = f"Hot lead: {leads[0].title[:60]} — call today"
    else:
        subject = f"{count} hot leads just came in — call today"

    def _item_html(item: HotAlertLead) -> str:
        size = _format_size(item.value_usd, item.area_sqft)
        trades = ", ".join(_TRADE_LABELS.get(t, t) for t in item.trades)
        city = item.jurisdiction.replace(", TX", "")
        meta = " · ".join(p for p in [size, city, trades] if p)
        contact = ""
        if item.contact_name:
            contact = f"<div style='font-size:13px;color:#334155;margin-top:4px;'>Contact: <strong>{html.escape(item.contact_name)}</strong>"
            if item.contact_phone:
                digits = re.sub(r"\D", "", item.contact_phone)
                contact += (
                    f" · <a href='tel:{digits}' style='color:#047857;font-weight:600;text-decoration:underline;'>"
                    f"{html.escape(item.contact_phone)}</a>"
                )
            contact += "</div>"
        record_link = (
            f"<div style='margin-top:6px;'><a href='{html.escape(item.record_url)}' style='font-size:12px;color:#1d4ed8;'>View official record</a></div>"
            if item.record_url else ""
        )
        return (
            '<li style="margin:0 0 12px;padding:12px 14px;border:1px solid #e2e8f0;border-radius:8px;list-style:none;">'
            f'<div style="font-size:15px;font-weight:600;color:#0f172a;">{html.escape(item.title)}</div>'
            f'<div style="font-size:13px;color:#475569;margin-top:3px;">{html.escape(meta)}</div>'
            f'{contact}{record_link}'
            "</li>"
        )

    def _item_text(item: HotAlertLead) -> str:
        size = _format_size(item.value_usd, item.area_sqft)
        trades = ", ".join(_TRADE_LABELS.get(t, t) for t in item.trades)
        who = item.contact_name or "No company named yet"
        if item.contact_phone:
            who += f" · {item.contact_phone}"
        return f"- {item.title} ({size or item.jurisdiction})\n  {item.address} | Open for: {trades}\n  Contact: {who}"

    items_html = "".join(_item_html(l) for l in leads)
    items_text = "\n".join(_item_text(l) for l in leads)
    html_body = (
        '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:600px;margin:0 auto;padding:20px;color:#0f172a;">'
        '<div style="font-size:12px;font-weight:600;color:#dc2626;text-transform:uppercase;letter-spacing:.04em;">MinLane · Hot Lead Alert</div>'
        f'<h1 style="font-size:20px;margin:4px 0 4px;">Call {"this" if count == 1 else "these"} today</h1>'
        f'<p style="font-size:13px;color:#475569;margin:0 0 16px;">New high-priority lead{"s" if count != 1 else ""} for {html.escape(tenant_name)} — within typical trade-permit timing.</p>'
        f'<ul style="padding:0;margin:0;">{items_html}</ul>'
        '<div style="margin:22px 0;">'
        f'<a href="{APP_BASE_URL}/feed" style="display:inline-block;background:#1d4ed8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;">Open MinLane</a>'
        "</div>"
        '<p style="font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:12px;">'
        "Leads compiled from public Texas permit records. Verify independently before bidding."
        "</p></div>"
    )
    text_body = (
        f"MinLane Hot Lead Alert — {tenant_name}\n\n"
        f"{'New high-priority lead' if count == 1 else f'{count} new high-priority leads'} — call today:\n\n"
        f"{items_text}\n\n"
        f"Open MinLane: {APP_BASE_URL}/feed\n"
    )
    return subject, html_body, text_body


@dataclass(frozen=True)
class NudgeLead:
    project_id: str
    title: str
    address: str
    jurisdiction: str
    current_status: str
    days_since_update: int
    note: Optional[str]
    contact_name: Optional[str]
    record_url: Optional[str]


def render_follow_up_nudge_email(
    tenant_name: str,
    leads: list[NudgeLead],
) -> tuple[str, str, str]:
    """Return (subject, html_body, text_body) for a follow-up nudge email."""
    count = len(leads)
    subject = f"{count} job{'s' if count != 1 else ''} need a follow-up — check in today"

    _STATUS_LABELS = {"CONTACTED": "Contacted", "BIDDING": "Bidding"}

    def _item_html(item: NudgeLead) -> str:
        status_label = _STATUS_LABELS.get(item.current_status, item.current_status)
        note_html = (
            f"<div style='font-size:12px;color:#78350f;background:#fefce8;border:1px solid #fde68a;border-radius:4px;padding:4px 8px;margin-top:6px;'>"
            f"Note: {html.escape(item.note)}</div>"
        ) if item.note else ""
        contact_html = (
            f"<div style='font-size:12px;color:#475569;margin-top:4px;'>Contact on file: {html.escape(item.contact_name)}</div>"
        ) if item.contact_name else ""
        return (
            '<li style="margin:0 0 12px;padding:12px 14px;border:1px solid #e2e8f0;border-radius:8px;list-style:none;">'
            f'<div style="font-size:15px;font-weight:600;color:#0f172a;">{html.escape(item.title)}</div>'
            f'<div style="font-size:13px;color:#475569;margin-top:3px;">{html.escape(item.address)} · {html.escape(item.jurisdiction.replace(", TX", ""))}</div>'
            f'<div style="font-size:12px;color:#64748b;margin-top:4px;">Status: {status_label} · {item.days_since_update} days since last update</div>'
            f"{contact_html}{note_html}"
            "</li>"
        )

    def _item_text(item: NudgeLead) -> str:
        status_label = _STATUS_LABELS.get(item.current_status, item.current_status)
        lines = [f"- {item.title}", f"  {item.address} | {status_label} · {item.days_since_update} days since last update"]
        if item.contact_name:
            lines.append(f"  Contact: {item.contact_name}")
        if item.note:
            lines.append(f"  Note: {item.note}")
        return "\n".join(lines)

    items_html = "".join(_item_html(l) for l in leads)
    items_text = "\n".join(_item_text(l) for l in leads)
    html_body = (
        '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;max-width:600px;margin:0 auto;padding:20px;color:#0f172a;">'
        '<div style="font-size:12px;font-weight:600;color:#d97706;text-transform:uppercase;letter-spacing:.04em;">MinLane · Follow-up Reminder</div>'
        f'<h1 style="font-size:20px;margin:4px 0 4px;">Time to check in on {count} job{"s" if count != 1 else ""}</h1>'
        f'<p style="font-size:13px;color:#475569;margin:0 0 16px;">These leads for {html.escape(tenant_name)} haven\'t been updated in a few days. A quick check-in keeps deals moving.</p>'
        f'<ul style="padding:0;margin:0;">{items_html}</ul>'
        '<div style="margin:22px 0;">'
        f'<a href="{APP_BASE_URL}/leads?view=active" style="display:inline-block;background:#1d4ed8;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-size:14px;font-weight:600;">Open In Progress</a>'
        "</div>"
        '<p style="font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:12px;">'
        'Dismiss a reminder on any lead card in MinLane to stop receiving nudges for that job.'
        "</p></div>"
    )
    text_body = (
        f"MinLane Follow-up Reminder — {tenant_name}\n\n"
        f"These {count} job{'s' if count != 1 else ''} haven't been updated in a few days:\n\n"
        f"{items_text}\n\n"
        f"Open In Progress: {APP_BASE_URL}/leads?view=active\n"
    )
    return subject, html_body, text_body


def send_via_resend(
    *,
    api_key: str,
    to_email: str,
    subject: str,
    html_body: str,
    text_body: str,
    from_addr: str = DEFAULT_FROM,
    reply_to: str = DEFAULT_REPLY_TO,
    unsubscribe_url: Optional[str] = None,
    client: Optional[httpx.Client] = None,
) -> str:
    """Send one email via Resend REST API and return the provider message ID."""
    owns = client is None
    sess = client or httpx.Client(timeout=20.0)
    payload: dict[str, object] = {
        "from": from_addr,
        "to": [to_email],
        "reply_to": reply_to,
        "subject": subject,
        "html": html_body,
        "text": text_body,
    }
    if unsubscribe_url:
        payload["headers"] = {"List-Unsubscribe": f"<{unsubscribe_url}>"}
    try:
        r = sess.post(
            RESEND_EMAILS_URL,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            json=payload,
        )
        r.raise_for_status()
        data = r.json()
        return str(data.get("id") or "")
    finally:
        if owns:
            sess.close()
