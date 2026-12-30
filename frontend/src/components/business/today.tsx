"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Ban, Bookmark, CalendarClock, Check, ChevronDown, Copy, MapPin, NotebookPen, PartyPopper, Phone, Undo2 } from "lucide-react";
import { useAccount, useLeadCounts, useLeads, useSetNote, useSetStatus, useSnooze } from "@/lib/hooks";
import { callOpener } from "@/lib/next-five";
import { outreachGuidance, recordAge } from "@/lib/priority";
import {
  DAILY_CALL_GOAL,
  FollowUp,
  pickFollowUps,
  TODAY_RESEARCH_LIMIT,
  tomorrowDfw,
  workedToday,
} from "@/lib/today";
import { Account, LeadProject, LeadStatus, STATUS_LABELS } from "@/lib/validators";
import { formatCompactUsd } from "@/lib/format";
import { LeadCard } from "./lead-card";
import { SubscriptionBar } from "./subscription-bar";
import { EmptyState, ErrorState, ListSkeleton } from "./states";

type Undo = { label: string; run: () => void };

const PARTY_SHORT = {
  permit_contractor: "building contractor",
  permit_applicant: "permit applicant",
  design_firm: "design firm (ask for GC)",
  owner: "owner",
} as const;

function hasDirectContact(lead: LeadProject): boolean {
  return (lead.project_parties ?? []).some((p) => Boolean(p.phone || p.estimating_phone || p.estimating_email || p.bid_portal_url));
}

function hasGcParty(lead: LeadProject): boolean {
  return (lead.project_parties ?? []).some((p) => p.role === "permit_contractor" || p.role === "permit_applicant");
}

function contactRank(lead: LeadProject): number {
  const parties = lead.project_parties ?? [];
  const hasEmailOrPortal = parties.some((p) => Boolean(p.estimating_email || p.bid_portal_url));
  const hasPhone = parties.some((p) => Boolean(p.estimating_phone || p.phone));
  return (hasGcParty(lead) ? 4 : 0) + (hasEmailOrPortal ? 2 : 0) + (hasPhone ? 1 : 0);
}

function buildBidInviteMailto(lead: LeadProject, email: string, partyName: string): string {
  const subject = `Bid Invite & Plans Request — ${lead.title} (${lead.address})`;
  const body =
    `Hi ${partyName} Estimating Team,\n\n` +
    `We saw the commercial project at ${lead.address} (${lead.jurisdiction}) — "${lead.title}".\n` +
    `We're a licensed commercial MEP contractor in the area and would love to be added to your bid list.\n\n` +
    `Could you share a link to the plans/drawings and let us know when trade bids are due?\n\n` +
    `Thanks,\n[Your Name]\n[Your Company]\n[Your Phone]`;
  return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function hasNamedCompany(lead: LeadProject): boolean {
  return (lead.project_parties ?? []).some((p) => Boolean(p.name?.trim()));
}

export function TodayWorkspace() {
  const account = useAccount();
  const ready = account.isSuccess && account.data.trades.length > 0;
  const call = useLeads({ view: "inbox", outreach: "call", snoozed: "hide", limit: DAILY_CALL_GOAL * 3 }, ready);
  const research = useLeads({ view: "inbox", outreach: "research", snoozed: "hide", limit: TODAY_RESEARCH_LIMIT * 5 }, ready);
  const saved = useLeads({ view: "saved", snoozed: "hide", limit: 50 }, ready);
  const active = useLeads({ view: "active", snoozed: "hide", limit: 50 }, ready);
  const closed = useLeads({ view: "closed", limit: 20 }, ready);
  const dismissed = useLeads({ view: "dismissed", limit: 20 }, ready);
  const counts = useLeadCounts(ready);
  const setStatus = useSetStatus();
  const setNote = useSetNote();
  const snooze = useSnooze();
  const [undo, setUndo] = useState<Undo | null>(null);
  const [notePrompt, setNotePrompt] = useState<{ projectId: string; title: string; draft: string } | null>(null);
  const [tab, setTab] = useState<SectionId | null>(null);

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 6000);
    return () => clearTimeout(timer);
  }, [undo]);

  if (account.error) return <ErrorState error={account.error} onRetry={() => account.refetch()} />;
  if (!account.data) {
    return (
      <div className="space-y-3">
        <p className="text-sm font-medium text-slate-600">Loading your account and today&rsquo;s queue…</p>
        <ListSkeleton />
      </div>
    );
  }
  if (account.data.trades.length === 0) {
    return (
      <EmptyState
        title="Pick your trades to get started"
        body="Choose the trades and cities you work in, and Today will line up your first calls."
      />
    );
  }

  const queries = [call, research, saved, active, closed, dismissed];
  const primaryQueries = [call, research];
  const failed = primaryQueries.find((q) => q.error);
  if (failed?.error) return <ErrorState error={failed.error} onRetry={() => queries.forEach((q) => q.refetch())} />;
  if (primaryQueries.some((q) => q.isLoading)) {
    return (
      <div className="space-y-3">
        <p className="text-sm font-medium text-slate-600">Loading today&rsquo;s top calls and early bid windows…</p>
        <ListSkeleton />
      </div>
    );
  }

  const now = new Date();
  const worked = [saved, active, closed, dismissed].flatMap((q) => q.data?.projects ?? []);
  const done = Math.min(workedToday(worked, now), DAILY_CALL_GOAL);
  const callSlots = Math.max(0, DAILY_CALL_GOAL - done);
  const directCalls = (call.data?.projects ?? [])
    .filter(hasNamedCompany)
    .sort((a, b) => contactRank(b) - contactRank(a));
  const earlyLeads = (research.data?.projects ?? [])
    .filter(hasNamedCompany)
    .sort((a, b) => contactRank(b) - contactRank(a));
  const seenIds = new Set<string>();
  const newCalls: LeadProject[] = [];
  // Prioritize real GC-backed permits with direct contacts first, then top early-bid TDLR leads.
  for (const lead of [...directCalls.slice(0, Math.max(1, callSlots - 1)), ...earlyLeads, ...directCalls]) {
    if (newCalls.length >= callSlots) break;
    if (seenIds.has(lead.project_id)) continue;
    seenIds.add(lead.project_id);
    newCalls.push(lead);
  }
  const followUps = pickFollowUps([...(saved.data?.projects ?? []), ...(active.data?.projects ?? [])], now);
  const busy = setStatus.isPending || snooze.isPending;

  const act = (lead: LeadProject, next: LeadStatus, label: string) =>
    setStatus.mutate(
      { projectId: lead.project_id, status: next },
      {
        onSuccess: () => {
          // Logging a follow-up keeps the status (only its date moves), so there is nothing to undo.
          setUndo(next === lead.status ? null : { label: `${label}: ${lead.title}`, run: () => setStatus.mutate({ projectId: lead.project_id, status: lead.status }) });
          if (next === "CONTACTED" || next === "BIDDING") {
            setNotePrompt({ projectId: lead.project_id, title: lead.title, draft: lead.note ?? "" });
          }
        },
      }
    );
  const later = (lead: LeadProject) =>
    snooze.mutate(
      { projectId: lead.project_id, until: tomorrowDfw(now) },
      { onSuccess: () => setUndo({ label: `Moved to tomorrow: ${lead.title}`, run: () => snooze.mutate({ projectId: lead.project_id, until: null }) }) }
    );

  const totalToday = newCalls.length + followUps.length;
  const dateLabel = now.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "America/Chicago" });

  return (
    <div className="space-y-5">
      {account.data.plan_status !== "ACTIVE" && <SubscriptionBar account={account.data} />}

      <section aria-label="Today's progress" className="rounded-xl border border-slate-200 bg-white px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm text-slate-600">{dateLabel}</p>
          <p className="text-sm font-medium text-slate-800">
            {done} of {DAILY_CALL_GOAL} jobs worked today
          </p>
        </div>
        <div className="mt-2 h-2 rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={DAILY_CALL_GOAL} aria-valuenow={done} aria-label="Jobs worked today">
          <div className="h-2 rounded-full bg-emerald-500 transition-all" style={{ width: `${(done / DAILY_CALL_GOAL) * 100}%` }} />
        </div>
        <p className="mt-2 text-sm text-slate-700">
          {totalToday === 0
            ? "All caught up for today."
            : [
                newCalls.length && `${newCalls.length} new call${newCalls.length === 1 ? "" : "s"} left`,
                followUps.length && `${followUps.length} follow-up${followUps.length === 1 ? "" : "s"} due`,
              ].filter(Boolean).join(" · ")}
        </p>
      </section>

      {notePrompt && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setNote.mutate(
              { projectId: notePrompt.projectId, note: notePrompt.draft.trim() || null },
              { onSuccess: () => setNotePrompt(null) }
            );
          }}
          className="rounded-xl border border-primary-200 bg-primary-50/70 p-3.5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="quick-call-note" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-900">
              <NotebookPen aria-hidden className="h-4 w-4 text-primary-700" />
              Add a 1-line call note for <span className="truncate font-semibold">{notePrompt.title}</span>
            </label>
            <button
              type="button"
              onClick={() => setNotePrompt(null)}
              className="text-xs font-medium text-slate-500 hover:text-slate-700"
            >
              Skip
            </button>
          </div>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              id="quick-call-note"
              type="text"
              maxLength={300}
              value={notePrompt.draft}
              onChange={(e) => setNotePrompt((p) => (p ? { ...p, draft: e.target.value } : null))}
              placeholder='e.g. "Spoke with Sarah — sending plans Thursday"'
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
            />
            <button
              type="submit"
              disabled={setNote.isPending}
              className="rounded-lg bg-primary-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-60"
            >
              {setNote.isPending ? "Saving…" : "Save note"}
            </button>
          </div>
        </form>
      )}

      <TodayTabs
        selected={tab}
        onSelect={setTab}
        sections={[
          {
            id: "call",
            title: "New calls today",
            shortTitle: "New calls",
            subtitle: "Your top pre-permit TDLR registrations and open building permits — each action clears the job from Today.",
            empty:
              callSlots === 0
                ? { icon: true, text: `You've worked ${DAILY_CALL_GOAL} jobs today. Nice work — come back tomorrow, or browse more in Leads.` }
                : { text: "No new callable leads right now. Fresh records arrive with each daily refresh." },
            items: newCalls.map((lead) => {
              const direct = hasDirectContact(lead);
              const projectDetail = lead.scope?.trim() || outreachGuidance(lead, recordAge(lead.signal_date, now)).detail;
              return (
                <TodayItem
                  key={lead.project_id}
                  lead={lead}
                  company={account.data}
                  why={projectDetail}
                  busy={busy}
                  actions={[
                    { label: "Mark contacted", icon: Phone, primary: direct, onClick: () => act(lead, "CONTACTED", "Moved to In progress") },
                    { label: "Save", icon: Bookmark, primary: !direct, onClick: () => act(lead, "SAVED", "Saved to Pipeline") },
                    { label: "Not a fit", icon: Ban, onClick: () => act(lead, "NOT_A_FIT", "Archived (Not a fit)") },
                  ]}
                  onLater={() => later(lead)}
                />
              );
            }),
          },

          {
            id: "followup",
            title: "Follow ups",
            subtitle: "Saved or contacted jobs that changed or haven't moved in 3+ days.",
            empty: { text: "No follow-ups due. Jobs you mark contacted return here after 3 days without an update." },
            items: followUps.map(({ lead, reason }: FollowUp) => (
              <TodayItem
                key={lead.project_id}
                lead={lead}
                company={account.data}
                why={reason}
                status={lead.status}
                busy={busy}
                actions={
                  lead.status === "SAVED"
                    ? [
                        { label: "Mark contacted", icon: Phone, primary: true, onClick: () => act(lead, "CONTACTED", "Moved to In progress") },
                        { label: "Not a fit", icon: Ban, onClick: () => act(lead, "NOT_A_FIT", "Archived (Not a fit)") },
                      ]
                    : [
                        { label: "Log follow-up", icon: Phone, primary: true, onClick: () => act(lead, lead.status, "Follow-up logged") },
                        ...(lead.status === "CONTACTED" ? [{ label: "Bidding", icon: ArrowRight, onClick: () => act(lead, "BIDDING", "Moved to Bidding") }] : []),
                        { label: "Won", icon: Check, onClick: () => act(lead, "WON", "Marked Won") },
                        { label: "Lost", icon: Ban, onClick: () => act(lead, "LOST", "Marked Lost") },
                      ]
                }
                onLater={() => later(lead)}
              />
            )),
          },
        ]}
      />

      <Link
        href="/leads"
        className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-primary-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
      >
        <span>
          {counts.data
            ? `Browse all ${counts.data.inbox.toLocaleString()} open lead${counts.data.inbox === 1 ? "" : "s"}, with filters and map`
            : "Browse all open leads, with filters and map"}
        </span>
        <ArrowRight aria-hidden className="h-4 w-4" />
      </Link>

      {(setStatus.error || snooze.error) && (
        <p role="alert" className="text-sm text-red-700">
          {(setStatus.error ?? snooze.error) instanceof Error ? (setStatus.error ?? snooze.error)!.message : "Could not update that job."}
        </p>
      )}

      {undo && (
        <div role="status" className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg">
          <span className="truncate">{undo.label}</span>
          <button
            type="button"
            onClick={() => {
              undo.run();
              setUndo(null);
            }}
            className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary-200 hover:text-white"
          >
            <Undo2 aria-hidden className="h-4 w-4" /> Undo
          </button>
        </div>
      )}
    </div>
  );
}

type SectionId = "call" | "followup";

interface TodaySectionConfig {
  id: SectionId;
  title: string;
  shortTitle?: string;
  subtitle: string;
  empty: { text: string; icon?: boolean };
  items: React.ReactNode[];
}

/**
 * Two clean queues: New calls today (capped 1-for-1 to remaining daily slots) and Follow ups.
 */
function TodayTabs({
  sections,
  selected,
  onSelect,
}: {
  sections: TodaySectionConfig[];
  selected: SectionId | null;
  onSelect: (id: SectionId) => void;
}) {
  const current = sections.find((s) => s.id === selected) ?? sections.find((s) => s.items.length > 0) ?? sections[0];
  const next = sections.find((s) => s.id !== current.id && s.items.length > 0);
  return (
    <section aria-label="Today's work" className="space-y-3">
      <div role="tablist" aria-label="Today's work" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        {sections.map((s) => {
          const active = s.id === current.id;
          return (
            <button
              key={s.id}
              id={`today-tab-${s.id}`}
              role="tab"
              type="button"
              aria-selected={active}
              aria-controls={`today-panel-${s.id}`}
              onClick={() => onSelect(s.id)}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 ${
                active ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <span className="truncate">
                {s.shortTitle ? (
                  <>
                    <span className="sm:hidden">{s.shortTitle}</span>
                    <span className="hidden sm:inline">{s.title}</span>
                  </>
                ) : (
                  s.title
                )}
              </span>
              <span
                className={`shrink-0 rounded-full px-1.5 py-0.5 text-xs tabular-nums ${
                  s.items.length > 0 ? "bg-primary-100 text-primary-800" : "bg-slate-200 text-slate-500"
                }`}
              >
                {s.items.length}
              </span>
            </button>
          );
        })}
      </div>

      <div id={`today-panel-${current.id}`} role="tabpanel" aria-labelledby={`today-tab-${current.id}`} className="space-y-3">
        <p className="text-sm text-slate-600">{current.subtitle}</p>
        {current.items.length > 0 ? (
          <ul className="space-y-3">{current.items}</ul>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 px-4 py-3 text-sm text-slate-600">
            <p className="flex items-center gap-2">
              {current.empty.icon && <PartyPopper aria-hidden className="h-4 w-4 text-emerald-600" />}
              {current.empty.text}
            </p>
            {next && (
              <button
                type="button"
                onClick={() => onSelect(next.id)}
                className="inline-flex items-center gap-1 rounded-lg bg-primary-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
              >
                Next: {next.title} ({next.items.length}) <ArrowRight aria-hidden className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

interface ItemAction {
  label: string;
  icon: typeof Phone;
  primary?: boolean;
  onClick: () => void;
}

function TodayItem({
  lead,
  company,
  why,
  status,
  busy,
  actions,
  onLater,
}: {
  lead: LeadProject;
  company: Account;
  why: string;
  status?: LeadStatus;
  busy: boolean;
  actions: ItemAction[];
  onLater: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const age = recordAge(lead.signal_date);
  const size = formatCompactUsd(lead.value_usd) ?? (lead.area_sqft ? `${Math.round(lead.area_sqft).toLocaleString()} sq ft` : null);
  const party = lead.project_parties?.[0];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(callOpener(lead, company));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setOpen(true);
    }
  };

  return (
    <li className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="space-y-2 p-4">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold leading-snug text-primary-800">{lead.title}</h3>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                {lead.address ? `${lead.address}, ${lead.jurisdiction}` : lead.jurisdiction}
              </span>
              {lead.stage === "EARLY_TDLR_REGISTRATION" && (
                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                  Early Bid Window
                </span>
              )}
            </div>
          </div>
          <p className="shrink-0 text-sm text-slate-500">
            {size && <span className="font-semibold text-slate-900">{size}</span>}
            {size && age !== null && " · "}
            {age !== null && (age === 0 ? "today" : `${age}d old`)}
            {status && <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">{STATUS_LABELS[status]}</span>}
          </p>
        </div>
        {why.trim().toLowerCase() !== lead.title.trim().toLowerCase() && (
          <p className="text-sm text-slate-800">{why}</p>
        )}
        {lead.note && (
          <p className="inline-flex items-center gap-1.5 rounded-md bg-amber-50 px-2.5 py-1 text-xs text-amber-950 ring-1 ring-amber-200/80">
            <NotebookPen aria-hidden className="h-3.5 w-3.5 shrink-0 text-amber-700" />
            <span><strong>Note:</strong> {lead.note}</span>
          </p>
        )}
        <p className="text-sm text-slate-600">
          <span className="font-medium text-slate-800">Who: </span>
          {party ? (
            <>
              {party.name} <span className="text-slate-500">({PARTY_SHORT[party.role]})</span>
              {party.estimator_name && (
                <>
                  {" · "}
                  <span className="font-medium text-slate-900">
                    {party.estimator_name}
                    {party.estimator_title ? ` (${party.estimator_title})` : ""}
                  </span>
                </>
              )}
              {(party.estimating_phone ?? party.phone) && (
                <>
                  {" · "}
                  <a href={`tel:${(party.estimating_phone ?? party.phone)!.replace(/\D/g, "")}`} className="font-semibold text-emerald-700 underline underline-offset-2">
                    {party.estimating_phone ?? party.phone}
                  </a>
                </>
              )}
              {party.estimating_email && (
                <>
                  {" · "}
                  <a
                    href={buildBidInviteMailto(lead, party.estimating_email, party.name)}
                    className="inline-flex items-center rounded bg-primary-50 px-1.5 py-0.5 text-xs font-semibold text-primary-800 ring-1 ring-primary-200 hover:bg-primary-100"
                    title={`Opens pre-filled bid invite & plans request to ${party.estimating_email}`}
                  >
                    Request Bid Invite &amp; Plans ({party.estimating_email})
                  </a>
                </>
              )}
              {party.bid_portal_url && (
                <>
                  {" · "}
                  <a href={party.bid_portal_url} target="_blank" rel="noopener noreferrer" className="font-medium text-primary-700 underline underline-offset-2">
                    Bid portal
                  </a>
                </>
              )}
            </>
          ) : (
            "No company named on the record"
          )}
          {" · "}
          <a
            href={`https://www.google.com/search?q=${encodeURIComponent(party ? `"${party.name}" ${lead.jurisdiction.replace(/,\s*TX$/, "")} TX` : `"${lead.address}" ${lead.jurisdiction.replace(/,\s*TX$/, "")} TX construction`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-primary-700 underline underline-offset-2"
          >
            {party ? "Search company" : "Search address"}<span className="sr-only"> (opens in new tab)</span>
          </a>
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {actions.map(({ label, icon: Icon, primary, onClick }) => (
            <button
              key={label}
              type="button"
              disabled={busy}
              onClick={onClick}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 disabled:opacity-60 sm:py-1.5 ${
                primary ? "bg-primary-600 text-white hover:bg-primary-700" : "border border-slate-300 text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Icon aria-hidden className="h-4 w-4" /> {label}
            </button>
          ))}
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-1 rounded px-2 py-2 text-xs text-slate-500 hover:bg-slate-50 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 sm:py-1"
          >
            <Copy aria-hidden className="h-3.5 w-3.5" /> {copied ? "Copied" : "Copy opener"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onLater}
            className="inline-flex items-center gap-1 rounded px-2 py-2 text-xs text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 disabled:opacity-60 sm:py-1"
          >
            <CalendarClock aria-hidden className="h-3.5 w-3.5" /> Later
          </button>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="ml-auto inline-flex items-center gap-1 rounded text-sm font-medium text-primary-700 hover:text-primary-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
          >
            {open ? "Hide details" : "Details"}
            <ChevronDown aria-hidden className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </div>
      </div>
      {open && (
        <div className="border-t border-slate-100 bg-slate-50/50">
          <LeadCard lead={lead} company={company} compactDetails />
        </div>
      )}
    </li>
  );
}
