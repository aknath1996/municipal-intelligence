"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronDown, CreditCard, MapPin, Phone, TrendingUp } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { LeadCard } from "@/components/business/lead-card";
import { SubscriptionBar } from "@/components/business/subscription-bar";
import { ListSkeleton, ErrorState } from "@/components/business/states";
import { useAccount, useLeads, useSetStatus } from "@/lib/hooks";
import { formatCompactUsd } from "@/lib/format";
import { Account, LeadProject, LeadStatus, LeadView, STATUS_LABELS, TRADE_LABELS } from "@/lib/validators";

const COLUMNS: { view: LeadView; label: string; accent: string; headerCls: string }[] = [
  { view: "saved",    label: "Saved",       accent: "text-primary-800",  headerCls: "border-primary-200 bg-primary-50" },
  { view: "active",   label: "In Progress", accent: "text-amber-800",    headerCls: "border-amber-200 bg-amber-50" },
  { view: "closed",   label: "Won / Lost",  accent: "text-emerald-800",  headerCls: "border-emerald-200 bg-emerald-50" },
];

function totalValue(leads: LeadProject[]): string | null {
  const vals = leads.flatMap((l) => (l.value_usd !== null ? [l.value_usd] : []));
  if (vals.length === 0) return null;
  return formatCompactUsd(vals.reduce((a, b) => a + b, 0));
}

function PipelineKanbanCard({
  lead,
  account,
  busy,
  onStatus,
}: {
  lead: LeadProject;
  account?: Account;
  busy: boolean;
  onStatus: (s: LeadStatus) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const val =
    lead.value_usd !== null
      ? formatCompactUsd(lead.value_usd)
      : lead.area_sqft !== null
        ? `${lead.area_sqft.toLocaleString()} sf`
        : null;
  const party = (lead.project_parties ?? [])[0];
  const phone = party?.phone || party?.estimating_phone;
  const city = lead.jurisdiction.split(",")[0].trim();

  const quickActions: { label: string; next: LeadStatus; primary?: boolean }[] =
    lead.status === "SAVED"
      ? [
          { label: "Contacted", next: "CONTACTED", primary: true },
          { label: "Bidding", next: "BIDDING" },
        ]
      : lead.status === "CONTACTED"
        ? [
            { label: "Bidding", next: "BIDDING", primary: true },
            { label: "Won", next: "WON" },
            { label: "Lost", next: "LOST" },
          ]
        : lead.status === "BIDDING"
          ? [
              { label: "Won", next: "WON", primary: true },
              { label: "Lost", next: "LOST" },
            ]
          : [{ label: "Reopen", next: "CONTACTED" }];

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm transition-colors hover:border-slate-300">
      <div className="flex items-start justify-between gap-2">
        <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900">{lead.title}</h3>
        {val && <span className="shrink-0 text-xs font-bold tabular-nums text-slate-900">{val}</span>}
      </div>

      <p className="mt-1 flex items-center gap-1 truncate text-xs text-slate-500">
        <MapPin aria-hidden className="h-3 w-3 shrink-0" />
        <span className="truncate">
          {city} · {lead.address}
        </span>
      </p>

      {party && (
        <p className="mt-2 truncate text-xs text-slate-700">
          <span className="font-medium text-slate-900">{party.name}</span>
          {phone && (
            <a
              href={`tel:${phone.replace(/[^\d+]/g, "")}`}
              className="ml-1.5 inline-flex items-center gap-0.5 font-semibold text-emerald-700 hover:underline"
            >
              <Phone aria-hidden className="h-3 w-3" /> {phone}
            </a>
          )}
        </p>
      )}

      {lead.note && (
        <p className="mt-1.5 line-clamp-2 rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-950">
          {lead.note}
        </p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-1">
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700">
          {STATUS_LABELS[lead.status]}
        </span>
        {lead.trades.map((t) => (
          <span key={t.lead_id} className="rounded bg-primary-50 px-1.5 py-0.5 text-[10px] font-medium text-primary-800">
            {TRADE_LABELS[t.trade]}
          </span>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-100 pt-2.5">
        <div className="flex flex-wrap gap-1.5">
          {quickActions.map((a) => (
            <button
              key={a.next}
              type="button"
              disabled={busy}
              onClick={() => onStatus(a.next)}
              className={`rounded-md px-2 py-1 text-[11px] font-semibold disabled:opacity-50 ${
                a.primary
                  ? "bg-primary-600 text-white hover:bg-primary-700"
                  : "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {a.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-0.5 text-[11px] font-medium text-slate-500 hover:text-slate-800"
        >
          {expanded ? "Hide" : "Details"}
          <ChevronDown aria-hidden className={`h-3 w-3 transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>
      </div>

      {expanded && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <LeadCard
            lead={lead}
            company={account}
            busy={busy}
            onStatus={onStatus}
            showAiInsight={account?.has_access === true}
          />
        </div>
      )}
    </article>
  );
}

function PipelineColumn({
  view,
  label,
  accent,
  headerCls,
  account,
}: {
  view: LeadView;
  label: string;
  accent: string;
  headerCls: string;
  account: ReturnType<typeof useAccount>["data"];
}) {
  const q = useLeads({ view }, !!account);
  const setStatus = useSetStatus();
  const leads = useMemo(() => q.data?.projects ?? [], [q.data]);
  const pipelineValue = totalValue(leads);

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <div className={`rounded-xl border px-4 py-3 ${headerCls}`}>
        <div className="flex items-baseline justify-between gap-2">
          <h2 className={`text-sm font-bold uppercase tracking-wide ${accent}`}>{label}</h2>
          <span className={`text-xs font-semibold tabular-nums ${accent}`}>
            {leads.length} job{leads.length !== 1 ? "s" : ""}
          </span>
        </div>
        {pipelineValue && (
          <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-600">
            <TrendingUp aria-hidden className="h-3 w-3" />
            {pipelineValue} stated value
          </p>
        )}
      </div>

      {q.isLoading && <ListSkeleton />}
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}

      {leads.length === 0 && !q.isLoading && !q.error && (
        <p className="rounded-lg border border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-500">
          No jobs here yet.
        </p>
      )}

      <div className="space-y-2.5">
        {leads.map((lead) => (
          <PipelineKanbanCard
            key={lead.project_id}
            lead={lead}
            account={account ?? undefined}
            busy={setStatus.isPending}
            onStatus={(s: LeadStatus) => setStatus.mutate({ projectId: lead.project_id, status: s })}
          />
        ))}
      </div>
    </section>
  );
}

export default function PipelinePage() {
  const account = useAccount();

  if (account.error) {
    return (
      <AppShell title="Pipeline">
        <ErrorState error={account.error} onRetry={() => account.refetch()} />
      </AppShell>
    );
  }

  if (!account.data) {
    return (
      <AppShell title="Pipeline">
        <ListSkeleton />
      </AppShell>
    );
  }

  if (!account.data.has_access) {
    return (
      <AppShell title="Pipeline">
        <SubscriptionBar account={account.data} />
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center">
          <CreditCard aria-hidden className="mx-auto mb-3 h-8 w-8 text-slate-400" />
          <p className="font-semibold text-slate-900">Pipeline is for active subscribers</p>
          <p className="mt-1 text-sm text-slate-600">
            Upgrade to track saved, in-progress, and won jobs with their total stated value.
          </p>
        </div>
      </AppShell>
    );
  }

  const { trades } = account.data;

  return (
    <AppShell
      title="Leads"
      subtitle={`Pipeline board for ${trades.map((t) => TRADE_LABELS[t]).join(", ")} jobs you've saved or worked`}
    >
      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 text-xs font-semibold">
        <Link href="/leads" className="rounded-md px-3 py-1.5 text-slate-600 hover:text-slate-900">
          List &amp; Map
        </Link>
        <span className="rounded-md bg-white px-3 py-1.5 text-slate-900 shadow-sm">Pipeline Board</span>
      </div>

      {account.data.plan_status !== "ACTIVE" && <SubscriptionBar account={account.data} />}

      <div className="grid gap-5 lg:grid-cols-3">
        {COLUMNS.map((col) => (
          <PipelineColumn key={col.view} {...col} account={account.data} />
        ))}
      </div>

      <p className="text-xs text-slate-500">
        Pipeline shows jobs you&rsquo;ve saved or moved to Contacted, Bidding, Won, or Lost.
        Open inbox leads live on the <a href="/leads" className="font-medium text-primary-700 underline">All leads</a> page.
        Job values are from public permit records — not your internal bid estimates.
      </p>
    </AppShell>
  );
}
