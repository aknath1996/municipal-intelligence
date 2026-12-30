"use client";

import { useEffect, useId, useState } from "react";
import { Ban, Bell, BellOff, Bookmark, BookmarkCheck, ChevronDown, ExternalLink, Inbox, Loader2, MapPin, RefreshCw, Sparkles } from "lucide-react";
import { dataSource } from "@/lib/api-client";
import { useHydrateLead } from "@/lib/hooks";
import {
  LeadProject,
  LeadStatus,
  sourceLabel,
  STAGE_DESCRIPTIONS,
  STAGE_LABELS,
  STATUS_LABELS,
  TRADE_LABELS,
} from "@/lib/validators";
import { DFW_TIME_ZONE, leadSignalLabel, outreachGuidance, recordAge } from "@/lib/priority";
import { formatCompactUsd, formatDate } from "@/lib/format";
import { callOpener, OpenerCompany } from "@/lib/next-five";

const ACTION_STYLE: Record<ReturnType<typeof outreachGuidance>["action"], string> = {
  "Call first": "border-emerald-200 bg-emerald-50 text-emerald-950",
  "Research first": "border-sky-200 bg-sky-50 text-sky-950",
  "Verify first": "border-amber-200 bg-amber-50 text-amber-950",
  Deprioritize: "border-slate-200 bg-slate-50 text-slate-800",
};

const WORKFLOW: LeadStatus[] = ["CONTACTED", "BIDDING", "WON", "LOST"];
// Sources whose records carry no permit status at all.
const STATUS_NOT_PUBLISHED: Partial<Record<NonNullable<LeadProject["signal_source"]>, string>> = {
  DALLAS_OPENDATA: "the City of Dallas",
  APPRAISAL_DISTRICT: "the appraisal district",
};
const PARTY_LABELS = {
  permit_contractor: "Building contractor on permit",
  permit_applicant: "Applicant on permit (confirm if GC)",
  design_firm: "Design firm on registration",
  owner: "Owner on registration",
} as const;

const PARTY_NEXT_STEP = {
  permit_contractor: "Ask who is handling quotes for your trade.",
  permit_applicant: "Ask who the GC is and who is taking trade bids.",
  design_firm: "Ask who the GC is and how to get on the bid list.",
  owner: "Backup contact if you can't reach the design firm or GC.",
} as const;

function signalWindowLabel(lead: LeadProject, hasUpdates: boolean, registration: boolean): string {
  if (hasUpdates && !registration) return STAGE_LABELS.NEW_COMMERCIAL_PERMIT;
  if (lead.stage === "MISSING_TRADE_PERMIT") return "Trade permits not yet filed";
  if (lead.stage === "EARLY_TDLR_REGISTRATION") return "Early signal — no city permit yet";
  return leadSignalLabel(lead);
}

function signalWindowDescription(lead: LeadProject): string {
  if (lead.stage === "MISSING_TRADE_PERMIT") {
    const trades = lead.trades.map(({ trade }) => TRADE_LABELS[trade].toLowerCase());
    const list = trades.length <= 1 ? (trades[0] ?? "trade") : trades.slice(0, -1).join(", ") + " or " + trades[trades.length - 1];
    return `Building permit is in but no ${list} permit has been filed yet — trade subs may not be locked in. This is your window to call.`;
  }
  return STAGE_DESCRIPTIONS[lead.stage];
}

interface LeadCardProps {
  lead: LeadProject;
  onStatus?: (status: LeadStatus) => void;
  busy?: boolean;
  /** The signed-in company, for the call opener. */
  company?: OpenerCompany;
  /** Render incremental details only (when expanded inside a Today row). */
  compactDetails?: boolean;
  /** Show the AI-powered bid-opportunity insight button (active subscribers only). */
  showAiInsight?: boolean;
}

/** Web searches for a company named on the record; nothing is looked up or stored by MinLane. */
function companySearches(name: string, jurisdiction: string) {
  const city = jurisdiction.replace(/,\s*TX$/, "");
  return [
    { label: "Google", href: `https://www.google.com/search?q=${encodeURIComponent(`"${name}" ${city} TX`)}` },
    { label: "LinkedIn", href: `https://www.linkedin.com/search/results/companies/?keywords=${encodeURIComponent(name)}` },
  ];
}

function CompanySearchLinks({ name, jurisdiction }: { name: string; jurisdiction: string }) {
  return (
    <span className="text-xs text-slate-600">
      Find contact info:{" "}
      {companySearches(name, jurisdiction).map(({ label, href }, i) => (
        <span key={label}>
          {i > 0 && " · "}
          <a href={href} target="_blank" rel="noopener noreferrer" className="font-medium text-primary-700 underline underline-offset-2">
            {label}<span className="sr-only"> search for {name} (opens in new tab)</span>
          </a>
        </span>
      ))}
    </span>
  );
}

function WinProbability({ projectId }: { projectId: string }) {
  const [data, setData] = useState<{ probability: number | null; total_outcomes: number } | null>(null);

  useEffect(() => {
    fetch(`/api/leads/win-probability?project_id=${encodeURIComponent(projectId)}`)
      .then((r) => r.json() as Promise<{ probability: number | null; total_outcomes: number }>)
      .then(setData)
      .catch(() => {});
  }, [projectId]);

  if (!data || data.probability === null) return null;
  const pct = Math.round(data.probability * 100);
  return (
    <p className="text-[11px] tabular-nums text-slate-500">
      Win rate{" "}
      <span className={`font-semibold ${pct >= 60 ? "text-emerald-700" : pct >= 40 ? "text-amber-700" : "text-slate-600"}`}>
        {pct}%
      </span>{" "}
      <span className="text-slate-400">({data.total_outcomes} past quotes)</span>
    </p>
  );
}

export function LeadCard({ lead, onStatus, busy, company, compactDetails = false, showAiInsight = false }: LeadCardProps) {
  const [open, setOpen] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [nudgeDismissed, setNudgeDismissed] = useState(false);
  const hydrate = useHydrateLead();

  async function fetchAiInsight() {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch("/api/leads/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project_id: lead.project_id }),
      });
      const data = (await res.json()) as { analysis?: string; message?: string };
      if (!res.ok) throw new Error(data.message ?? "Analysis failed");
      setAiAnalysis(data.analysis ?? null);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : "Could not load analysis");
    } finally {
      setAiLoading(false);
    }
  }
  async function dismissNudge() {
    if (lead.status !== "CONTACTED" && lead.status !== "BIDDING") return;
    setNudgeDismissed(true);
    await fetch("/api/leads/nudge-dismiss", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ project_id: lead.project_id, status: lead.status }),
    }).catch(() => {});
  }

  const panelId = useId();
  const statusId = useId();
  const age = recordAge(lead.signal_date);
  const guidance = outreachGuidance(lead, age);
  const value = formatCompactUsd(lead.value_usd);
  const size = lead.area_sqft ? `${Math.round(lead.area_sqft).toLocaleString()} sq ft` : null;
  const saved = lead.status === "SAVED";
  const daysSinceStatusUpdate = lead.status_updated_at
    ? Math.floor((Date.now() - new Date(lead.status_updated_at).getTime()) / 86_400_000)
    : null;
  const needsFollowUp =
    !nudgeDismissed &&
    (lead.status === "CONTACTED" || lead.status === "BIDDING") &&
    daysSinceStatusUpdate !== null &&
    daysSinceStatusUpdate >= 3;
  const signalDate = formatDate(lead.signal_date);
  const addedDate = formatDate(lead.first_seen, DFW_TIME_ZONE);
  // `first_seen` is tracked per address; on buildings with older filings it can
  // predate this lead's own permit, which reads as a contradiction next to the
  // permit date. Only surface "Added" when it is on/after the signal date.
  const showAddedDate =
    Boolean(lead.first_seen) &&
    (!lead.signal_date || new Date(lead.first_seen as string) >= new Date(lead.signal_date));
  const registration = lead.stage === "EARLY_TDLR_REGISTRATION";
  const updates = lead.saved_trade_filings ?? [];
  const hasUpdates = updates.length > 0;
  const parties = lead.project_parties ?? [];
  const hasDirectContact = parties.some((p) => Boolean(p.phone || p.estimating_phone || p.estimating_email || p.bid_portal_url));
  const permitLookup = lead.city_permit_lookup;
  const schedule = lead.planned_schedule;
  const sameAddress = lead.address_registration;

  return (
    <article
      className={
        compactDetails
          ? "bg-transparent"
          : "rounded-xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md"
      }
    >
      <div className={compactDetails ? "divide-y divide-slate-200/80 px-4 py-2 sm:px-5" : "divide-y divide-slate-100 p-4 sm:p-5"}>
        {/* Level 1: decide in three seconds (omitted when expanded inside Today) */}
        {!compactDetails && (
          <div className="space-y-3 pb-3.5">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="space-y-1">
                  <h3 className="text-base font-semibold leading-snug text-primary-800 sm:text-lg">{lead.title}</h3>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {registration && (
                      <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                        Early Bid Window
                      </span>
                    )}
                    {lead.status !== "NEW" && (
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                        {STATUS_LABELS[lead.status]}
                      </span>
                    )}
                    {needsFollowUp && (
                      <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-semibold text-orange-800 ring-1 ring-orange-200">
                        <Bell aria-hidden className="mr-0.5 inline h-3 w-3" />
                        Follow up — {daysSinceStatusUpdate}d
                      </span>
                    )}
                    {lead.trades.map((t) => (
                      <span
                        key={t.lead_id}
                        className="rounded-full bg-primary-100 px-2.5 py-0.5 text-[11px] font-medium text-primary-800 ring-1 ring-primary-300"
                      >
                        {TRADE_LABELS[t.trade]}
                      </span>
                    ))}
                  </div>
                </div>
                <p className="mt-1 flex items-center gap-1 text-sm text-slate-600">
                  <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {lead.address}, {lead.jurisdiction}
                    {lead.zip_code && ` ${lead.zip_code}`}
                  </span>
                </p>
              </div>
              {(value || size) && (
                <div className="shrink-0 text-right">
                  <p className="text-lg font-bold tabular-nums text-slate-900 sm:text-xl">{value ?? size}</p>
                  <p className="text-[11px] uppercase tracking-wide text-slate-500">{value ? "Project value" : "Building size"}</p>
                  <p className="text-[11px] tabular-nums text-slate-400">
                    Confidence{" "}
                    <span className={`font-semibold ${lead.priority >= 80 ? "text-emerald-600" : lead.priority >= 60 ? "text-amber-600" : "text-slate-500"}`}>
                      {lead.priority}
                    </span>
                    /100
                  </p>
                  {(lead.status === "CONTACTED" || lead.status === "BIDDING") && (
                    <WinProbability projectId={lead.project_id} />
                  )}
                </div>
              )}
            </div>

            {hasUpdates ? (
              <section aria-label="Saved lead update" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                <p><strong>Recheck first:</strong> We found matching trade permit records dated after you saved this lead. Ask whether quotes are still being accepted.</p>
                <ul className="mt-1 space-y-1">
                  {updates.map((update) => (
                    <li key={update.filing_id} className="flex flex-wrap items-baseline gap-x-2 text-xs">
                      <span>{TRADE_LABELS[update.trade]} · <time dateTime={update.filed_date}>{formatDate(update.filed_date)}</time></span>
                      {update.source_url && (
                        <a href={update.source_url} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">
                          Permit {update.permit_number} <span className="sr-only">(opens in new tab)</span>
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ) : (
              <div className={`rounded-lg border px-3 py-2 text-sm ${ACTION_STYLE[guidance.action]}`}>
                <p><strong>{guidance.action}:</strong> {guidance.detail}</p>
              </div>
            )}
            {lead.note && (
              <p className="rounded-md bg-amber-50 px-3 py-1.5 text-xs text-amber-950 ring-1 ring-amber-200/80">
                <strong>Call note:</strong> {lead.note}
              </p>
            )}
          </div>
        )}

        <section aria-label="Who to contact" className="py-3 text-sm">
          <p className="font-semibold text-slate-900">Who to call</p>
          {parties.length === 0 ? (
            <p className="mt-0.5 text-slate-600">
              {registration
                ? "No design firm or owner is named on this registration."
                : "No contractor or applicant company named yet."}
            </p>
          ) : !hasDirectContact ? (
            <p className="mt-0.5 text-xs text-slate-500">
              No direct number found — search Google or LinkedIn for an office contact.
            </p>
          ) : null}
          {parties.length > 0 ? (
            <ol className="mt-1.5 space-y-2.5">
              {parties.map(({ role, name, license, phone, website, estimating_email, estimating_phone, estimator_name, estimator_title, bid_portal_url, source_url }, idx) => (
                <li key={`${role}-${name}`} className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-semibold text-slate-400">{idx + 1}.</span>
                    <span className="font-semibold text-slate-900">{name}</span>
                    {estimator_name && (
                      <span className="text-xs text-slate-600">
                        · {estimator_name}{estimator_title ? ` (${estimator_title})` : ""}
                      </span>
                    )}
                    <span className="text-xs text-slate-500">
                      {PARTY_LABELS[role]}
                      {license && <> · Lic <span className="font-mono">{license}</span></>}
                    </span>
                  </div>
                  <div className="ml-5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {(estimating_phone ?? phone) && (
                      <a
                        href={`tel:${(estimating_phone ?? phone)!.replace(/\D/g, "")}`}
                        className="text-xs font-semibold text-emerald-700 underline underline-offset-2"
                      >
                        {estimating_phone ?? phone}
                      </a>
                    )}
                    {estimating_email && (
                      <a
                        href={`mailto:${estimating_email}?subject=${encodeURIComponent(`Bid Invite & Plans Request — ${lead.title} (${lead.address})`)}&body=${encodeURIComponent(`Hi ${name} Estimating Team,\n\nWe saw the commercial project at ${lead.address} (${lead.jurisdiction}) — "${lead.title}". We're a licensed commercial MEP contractor and would love to be added to your bid list. Could you share a link to the plans/drawings and let us know when trade bids are due?\n\nThanks,\n[Your Name]\n[Your Company]\n[Your Phone]`)}`}
                        className="inline-flex items-center rounded bg-primary-50 px-2 py-0.5 text-xs font-semibold text-primary-800 ring-1 ring-primary-200 hover:bg-primary-100"
                        title={`Opens pre-filled bid invite & plans request to ${estimating_email}`}
                      >
                        Request Bid Invite &amp; Plans ({estimating_email})
                      </a>
                    )}
                    {bid_portal_url && (
                      <a
                        href={bid_portal_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-medium text-primary-700 underline underline-offset-2"
                      >
                        Bid portal<span className="sr-only"> for {name} (opens in new tab)</span>
                      </a>
                    )}
                    {website && (
                      <a
                        href={website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-medium text-primary-700 underline underline-offset-2"
                      >
                        Website<span className="sr-only"> for {name} (opens in new tab)</span>
                      </a>
                    )}
                    {source_url && source_url !== lead.signal_source_url && (
                      <a href={source_url} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-primary-700 underline underline-offset-2">
                        View record<span className="sr-only"> for {name} (opens in new tab)</span>
                      </a>
                    )}
                    <CompanySearchLinks name={name} jurisdiction={lead.jurisdiction} />
                  </div>
                  <p className="ml-5 text-xs italic text-slate-500">{PARTY_NEXT_STEP[role]}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p className="mt-1 text-xs text-slate-600">
              Find who&rsquo;s building:{" "}
              <a
                href={`https://www.google.com/search?q=${encodeURIComponent(`"${lead.address}" ${lead.jurisdiction.replace(/,\s*TX$/, "")} TX construction`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-primary-700 underline underline-offset-2"
              >
                Search this address<span className="sr-only"> on Google (opens in new tab)</span>
              </a>
              {(sameAddress?.owner || sameAddress?.design_firm) && " · See separate Texas registration below."}
            </p>
          )}
          {lead.signal_source_url?.includes("CapDetail.aspx") ? (
            <p className="mt-2 text-xs text-slate-600">
              <a
                href={lead.signal_source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-primary-700 underline underline-offset-2"
              >
                Open exact official city permit record
                <ExternalLink aria-hidden className="h-3 w-3" />
                <span className="sr-only"> (opens in new tab)</span>
              </a>
            </p>
          ) : permitLookup ? (
            <div className="mt-2 space-y-1 text-xs text-slate-600">
              <div className="flex flex-wrap items-center gap-2">
                {dataSource === "api" && (
                  <button
                    type="button"
                    disabled={hydrate.isPending}
                    onClick={() => hydrate.mutate(lead.project_id)}
                    className="inline-flex items-center gap-1 rounded-md border border-primary-200 bg-primary-50 px-2.5 py-1 font-medium text-primary-800 hover:bg-primary-100 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
                  >
                    <RefreshCw aria-hidden className={`h-3 w-3 ${hydrate.isPending ? "animate-spin" : ""}`} />
                    {hydrate.isPending ? "Checking city record…" : "Check city record now"}
                  </button>
                )}
                <a
                  href={permitLookup.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary-700 underline underline-offset-2"
                >
                  Open city search
                  <ExternalLink aria-hidden className="h-3 w-3" />
                  <span className="sr-only"> (opens in new tab)</span>
                </a>
                <span>
                  (<span className="font-mono font-semibold text-slate-800">{permitLookup.number}</span> in{" "}
                  <strong>{permitLookup.field}</strong>)
                </span>
              </div>
              {hydrate.isError && (
                <p role="alert" className="text-amber-800">
                  {hydrate.error instanceof Error ? hydrate.error.message : "Could not check city record right now."}
                </p>
              )}
            </div>
          ) : null}
        </section>

        <section aria-label="Opportunity status" className="py-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-slate-900">
              {signalWindowLabel(lead, hasUpdates, registration)}
            </p>
            {lead.stage === "MISSING_TRADE_PERMIT" && !hasUpdates && (
              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                Window open
              </span>
            )}
          </div>
          {!hasUpdates && <p className="mt-0.5 text-xs text-slate-600">{signalWindowDescription(lead)}</p>}
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-slate-600">
            <span>
              {registration ? "Registration date" : "Building permit date"}:{" "}
              {signalDate && lead.signal_date ? <time dateTime={lead.signal_date}>{signalDate}</time> : "Not stated"}
              {age !== null && <span className="font-semibold"> ({age === 0 ? "today" : `${age} ${age === 1 ? "day" : "days"} ago`})</span>}
            </span>
            {lead.signal_status ? (
              <span>Status: <span className="font-semibold">{lead.signal_status}</span></span>
            ) : !registration && lead.signal_source && STATUS_NOT_PUBLISHED[lead.signal_source] ? (
              <span>Status: not provided by {STATUS_NOT_PUBLISHED[lead.signal_source]}</span>
            ) : null}
            {addedDate && lead.first_seen && showAddedDate && (
              <span>Added: <time dateTime={lead.first_seen}>{addedDate}</time></span>
            )}
            {lead.signal_source_url && !lead.signal_source_url.includes("CapDetail.aspx") && (
              <a
                href={lead.signal_source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded font-medium text-primary-700 underline underline-offset-2 hover:text-primary-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
              >
                {registration ? "View registration" : "View permit source"}
                <ExternalLink aria-hidden className="h-3 w-3" />
                <span className="sr-only"> (opens in new tab)</span>
              </a>
            )}
          </div>
          {lead.signal_source === "APPRAISAL_DISTRICT" && (
            <p className="mt-1.5 text-xs text-slate-600">Appraisal district records can appear weeks after the city permit date.</p>
          )}
          {lead.size_band === "MEGA" && (
            <p className="mt-1.5 text-xs text-slate-600">
              Very large project ($25M and up, or the size listed suggests it). Trade contractors on projects this size are
              often chosen early, so it ranks lower. Confirm before investing time.
            </p>
          )}
          {lead.other_building_permits > 0 && (
            <p className="mt-1.5 text-xs text-slate-600">
              {lead.other_building_permits === 1 ? "1 other active building permit is" : `${lead.other_building_permits} other active building permits are`}{" "}
              on file at this address. Trade permits here may belong to another job at the same address.
            </p>
          )}
          {lead.trades.filter((t) => t.same_parcel_permit).map(({ trade, same_parcel_permit: p }) => p && (
            <p key={trade} className="mt-1.5 text-xs text-slate-600">
              {TRADE_LABELS[trade]} permit {p.permit_number} was filed on the same parcel at {p.address} (
              <time dateTime={p.filed_date}>{formatDate(p.filed_date)}</time>). It may cover this job.{" "}
              <a href={p.source_url} target="_blank" rel="noopener noreferrer" className="font-medium text-primary-700 underline underline-offset-2">
                Source<span className="sr-only"> for {p.permit_number} (opens in new tab)</span>
              </a>
            </p>
          ))}
        </section>

        {schedule && (
          <section aria-label="Planned construction schedule" className="py-3 text-sm">
            <p className="font-semibold text-slate-900">Planned construction</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-700">
              {schedule.start_date && (
                <span>Start: <time dateTime={schedule.start_date}>{formatDate(schedule.start_date)}</time></span>
              )}
              {schedule.completion_date && (
                <span>Completion: <time dateTime={schedule.completion_date}>{formatDate(schedule.completion_date)}</time></span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Estimates from the Texas project registration, not bid deadlines.
            </p>
          </section>
        )}

        {sameAddress && (
          <section aria-label="Texas project registration" className="py-3 text-sm">
            <p className="font-semibold text-slate-900">Texas project registration</p>
            <p className="text-xs text-slate-500">
              State filing for this address — may be the same project or a different job at the building.
            </p>
            <p className="mt-1 text-slate-800">
              {[sameAddress.project_name, sameAddress.scope].filter(Boolean).join(": ") || "No project name stated"}
            </p>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
              <span>
                <span className="font-mono">{sameAddress.permit_number}</span>
                {sameAddress.filed_date && <> · Registered <time dateTime={sameAddress.filed_date}>{formatDate(sameAddress.filed_date)}</time></>}
                {sameAddress.status && ` · ${sameAddress.status}`}
              </span>
              {sameAddress.owner && <span>Owner: {sameAddress.owner}</span>}
              {sameAddress.design_firm && <span>Design firm: {sameAddress.design_firm}</span>}
              {(sameAddress.start_date || sameAddress.completion_date) && (
                <span>
                  Planned (estimates, not bid deadlines):
                  {sameAddress.start_date && <> start <time dateTime={sameAddress.start_date}>{formatDate(sameAddress.start_date)}</time></>}
                  {sameAddress.start_date && sameAddress.completion_date && ","}
                  {sameAddress.completion_date && <> completion <time dateTime={sameAddress.completion_date}>{formatDate(sameAddress.completion_date)}</time></>}
                </span>
              )}
              <a href={sameAddress.source_url} target="_blank" rel="noopener noreferrer" className="font-medium text-primary-700 underline underline-offset-2">
                View registration<span className="sr-only"> {sameAddress.permit_number} (opens in new tab)</span>
              </a>
            </div>
            {[sameAddress.owner, sameAddress.design_firm].filter((n): n is string => !!n).map((name) => (
              <p key={name} className="mt-1 flex flex-wrap gap-x-2 text-xs text-slate-600">
                <span>{name}:</span>
                <CompanySearchLinks name={name} jurisdiction={lead.jurisdiction} />
              </p>
            ))}
          </section>
        )}

        <details className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium text-primary-800">Draft a call opener</summary>
          <p className="my-2 text-xs text-slate-600">
            Built only from this record and your company introduction. Confirm who handles quotes before calling;
            companies on record are not verified bid contacts.
            {!company?.outreach_profile && " Add your company introduction under Edit at the top of the page to include it here."}
          </p>
          <label className="block">
            <span className="sr-only">Editable call opener for {lead.title}</span>
            <textarea
              key={callOpener(lead, company)}
              defaultValue={callOpener(lead, company)}
              rows={5}
              className="w-full rounded-md border border-slate-300 p-2 text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
            />
          </label>
        </details>

        {/* Actions: work the lead like an inbox */}
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          {onStatus && (
            <>
              <button
                type="button"
                disabled={busy}
                aria-pressed={saved}
                onClick={() => onStatus(saved ? "NEW" : "SAVED")}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 disabled:opacity-60 ${
                  saved ? "border-primary-600 bg-primary-50 text-primary-800" : "border-slate-300 text-slate-700 hover:bg-slate-50"
                }`}
              >
                {saved ? <BookmarkCheck aria-hidden className="h-4 w-4" /> : <Bookmark aria-hidden className="h-4 w-4" />}
                {saved ? "Saved" : "Save"}
              </button>

              <label htmlFor={statusId} className="sr-only">
                Set status for {lead.title}
              </label>
              <select
                id={statusId}
                disabled={busy}
                value={WORKFLOW.includes(lead.status) ? lead.status : ""}
                onChange={(e) => e.target.value && onStatus(e.target.value as LeadStatus)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 disabled:opacity-60"
              >
                <option value="">Move to…</option>
                {WORKFLOW.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </option>
                ))}
              </select>

              {lead.status === "NEW" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onStatus("NOT_A_FIT")}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 disabled:opacity-60"
                >
                  <Ban aria-hidden className="h-4 w-4" /> Not a fit
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onStatus("NEW")}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 disabled:opacity-60"
                >
                  <Inbox aria-hidden className="h-4 w-4" /> Back to inbox
                </button>
              )}
            </>
          )}

          {needsFollowUp && (
            <button
              type="button"
              onClick={dismissNudge}
              className="inline-flex items-center gap-1 rounded text-sm font-medium text-slate-500 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
            >
              <BellOff aria-hidden className="h-3.5 w-3.5" /> Dismiss reminder
            </button>
          )}

          {showAiInsight && !aiAnalysis && (
            <button
              type="button"
              disabled={aiLoading}
              onClick={fetchAiInsight}
              className="inline-flex items-center gap-1 rounded text-sm font-medium text-primary-700 hover:text-primary-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 disabled:opacity-60"
            >
              {aiLoading
                ? <><Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> Analyzing…</>
                : <><Sparkles aria-hidden className="h-3.5 w-3.5" /> AI insight</>}
            </button>
          )}

          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
            className="ml-auto flex items-center gap-1 rounded text-sm font-medium text-primary-700 hover:text-primary-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
          >
            {open ? "Hide evidence" : "Evidence & details"}
            <ChevronDown aria-hidden className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </div>

        {aiAnalysis && (
          <div className="rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-3 text-sm text-sky-950">
            <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-sky-700">
              <Sparkles aria-hidden className="h-3.5 w-3.5" /> AI bid-opportunity insight
            </p>
            <p>{aiAnalysis}</p>
            <button
              type="button"
              onClick={() => setAiAnalysis(null)}
              className="mt-1.5 text-xs text-sky-600 underline hover:text-sky-800"
            >
              Dismiss
            </button>
          </div>
        )}
        {aiError && (
          <p className="text-xs text-red-700">{aiError}</p>
        )}

        {/* Level 3: evidence on demand */}
        {open && (
          <div id={panelId} className="space-y-4 border-t border-slate-200 pt-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
              <Fact label="Project value" value={value} />
              <Fact label="Building size" value={size} />
              <Fact label="Contractor on building permit" value={lead.contractor} />
            </dl>

            <section aria-label="Public records">
              <h4 className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                Public records at this address
              </h4>
              <ol className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {lead.evidence.map((e) => (
                  <li key={e.filing_id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">{e.permit_type}</p>
                      <p className="text-xs text-slate-500">
                        {sourceLabel(e.source, lead.jurisdiction)} · <span className="font-mono">{e.permit_number}</span>
                        {e.status && ` · ${e.status}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-slate-600">
                      <span>{formatDate(e.filed_date) ?? "Date not stated"}</span>
                      {e.source_url ? (
                        <a
                          href={e.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-primary-700 hover:text-primary-800"
                        >
                          Source <ExternalLink aria-hidden className="h-3 w-3" />
                          <span className="sr-only">for {e.permit_number} (opens in new tab)</span>
                        </a>
                      ) : (
                        <span className="text-slate-400">Sample record</span>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
              <p className="mt-2 text-xs text-slate-500">
                From public records; may be incomplete or out of date. Not affiliated with any city or TDLR.
                Verify before you bid.{" "}
                <a href="/data-limitations" className="font-medium text-primary-700 underline underline-offset-2">
                  What our data can and can&apos;t tell you
                </a>
              </p>
            </section>
          </div>
        )}
      </div>
    </article>
  );
}

function Fact({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-slate-900">{value ?? <span className="text-slate-400">Not stated</span>}</dd>
    </div>
  );
}
