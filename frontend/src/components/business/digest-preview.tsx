"use client";

import Link from "next/link";
import { Mail } from "lucide-react";
import { useAccount, useLeads } from "@/lib/hooks";
import { DAILY_CALL_GOAL, TODAY_RESEARCH_LIMIT } from "@/lib/today";
import { LeadProject, TRADE_LABELS } from "@/lib/validators";
import { formatCompactUsd } from "@/lib/format";
import { EmptyState, ErrorState, ListSkeleton } from "./states";

const PARTY_LABEL = {
  permit_contractor: "Building contractor",
  permit_applicant: "Applicant on permit",
  design_firm: "Design firm",
  owner: "Owner",
} as const;

function DigestItem({ lead }: { lead: LeadProject }) {
  const party = lead.project_parties?.[0];
  const size = formatCompactUsd(lead.value_usd) ?? (lead.area_sqft ? `${Math.round(lead.area_sqft).toLocaleString()} sq ft` : "");
  const phone = party?.estimating_phone ?? party?.phone;
  return (
    <li className="rounded-lg border border-slate-200 px-3.5 py-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {lead.stage === "EARLY_TDLR_REGISTRATION" && (
            <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
              Early Bid Window
            </span>
          )}
          <p className="font-semibold text-slate-900">{lead.title}</p>
        </div>
        {size && <p className="shrink-0 text-sm font-bold tabular-nums text-slate-900">{size}</p>}
      </div>
      <p className="text-sm text-slate-600">
        {lead.address}, {lead.jurisdiction.replace(/,\s*TX$/, "")} · Open for{" "}
        {lead.trades.map((t) => TRADE_LABELS[t.trade]).join(", ")}
      </p>
      <p className="mt-1 text-sm text-slate-700">
        <span className="font-medium text-slate-800">Who: </span>
        {party ? (
          <>
            {party.name} <span className="text-slate-500">({PARTY_LABEL[party.role]})</span>
            {party.estimator_name && (
              <>
                {" · "}
                <span className="font-medium text-slate-900">{party.estimator_name}</span>
              </>
            )}
            {phone && (
              <>
                {" · "}
                <a href={`tel:${phone.replace(/\D/g, "")}`} className="font-semibold text-emerald-700 underline underline-offset-2">
                  {phone}
                </a>
              </>
            )}
            {party.estimating_email && (
              <>
                {" · "}
                <a href={`mailto:${party.estimating_email}`} className="font-semibold text-primary-700 underline underline-offset-2">
                  {party.estimating_email}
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
          "No company named yet"
        )}
      </p>
    </li>
  );
}

export function DigestPreview() {
  const account = useAccount();
  const ready = account.isSuccess;
  const calls = useLeads({ view: "inbox", outreach: "call", snoozed: "hide", limit: DAILY_CALL_GOAL }, ready);
  const early = useLeads({ view: "inbox", outreach: "research", snoozed: "hide", limit: TODAY_RESEARCH_LIMIT }, ready);

  const error = account.error ?? calls.error ?? early.error;
  if (error) return <ErrorState error={error} onRetry={() => { account.refetch(); calls.refetch(); early.refetch(); }} />;
  if (!account.data || !calls.data || !early.data) return <ListSkeleton rows={2} />;

  const callItems = calls.data.projects;
  const earlyItems = early.data.projects;
  const totalShown = callItems.length + earlyItems.length;

  return (
    <div className="mx-auto max-w-2xl overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm">
      <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
        <Mail aria-hidden className="h-4 w-4" />
        <span>
          <span className="font-medium text-slate-900">From:</span> MinLane ·{" "}
          <span className="font-medium text-slate-900">7:00 AM CT</span> ·{" "}
          {earlyItems.length > 0 && `${earlyItems.length} early bid window${earlyItems.length === 1 ? "" : "s"} · `}
          {callItems.length} to call for{" "}
          {account.data.tenant_name}
        </span>
      </div>
      <div className="space-y-5 p-5">
        <h2 className="text-xl font-semibold text-slate-900">Your morning brief</h2>
        {totalShown === 0 ? (
          <EmptyState title="Quiet morning" body="No new Early Bid Window or Call today leads right now, so we would not email you today." />
        ) : (
          <div className="space-y-5">
            {earlyItems.length > 0 && (
              <section className="space-y-2.5">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700">1. Early Bid Window (Pre-Permit TDLR)</h3>
                <ol className="space-y-2.5">
                  {earlyItems.map((lead) => <DigestItem key={lead.project_id} lead={lead} />)}
                </ol>
              </section>
            )}
            {callItems.length > 0 && (
              <section className="space-y-2.5">
                <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
                  {earlyItems.length > 0 ? "2." : "1."} Call today (Active Permits)
                </h3>
                <ol className="space-y-2.5">
                  {callItems.map((lead) => <DigestItem key={lead.project_id} lead={lead} />)}
                </ol>
              </section>
            )}
            <div>
              <Link
                href="/feed"
                className="inline-flex items-center rounded-lg bg-primary-700 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-800"
              >
                Open Today on MinLane
              </Link>
            </div>
          </div>
        )}
        <p className="border-t border-slate-200 pt-3 text-xs text-slate-500">
          Matches your Today queue: up to {DAILY_CALL_GOAL} Call today leads and {TODAY_RESEARCH_LIMIT} early TDLR projects.
          Delivered daily at 7:00 AM CT once email delivery is configured.
        </p>
      </div>
    </div>
  );
}
