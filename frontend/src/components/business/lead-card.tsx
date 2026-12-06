"use client";

import { useId, useState } from "react";
import { ChevronDown, ExternalLink, FileText, MapPin } from "lucide-react";
import {
  LeadProject,
  SOURCE_LABELS,
  STAGE_DESCRIPTIONS,
  STAGE_LABELS,
  TRADE_LABELS,
} from "@/lib/validators";
import { whyItMatters } from "@/lib/priority";
import { formatCompactUsd, formatDate } from "@/lib/format";
import { PriorityBadge } from "./priority-badge";

export function LeadCard({ lead }: { lead: LeadProject }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const value = formatCompactUsd(lead.value_usd);
  const reasons = whyItMatters(lead);

  return (
    <article className="rounded-xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md">
      <div className="space-y-3 p-4 sm:p-5">
        {/* Level 1: decide in three seconds */}
        <div className="flex items-start gap-4">
          <PriorityBadge score={lead.priority} />
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold leading-snug text-slate-900 sm:text-lg">{lead.title}</h3>
            <p className="mt-0.5 flex items-center gap-1 text-sm text-slate-600">
              <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {lead.address}, {lead.jurisdiction}
                {lead.zip_code && ` ${lead.zip_code}`}
              </span>
            </p>
            <p className="mt-0.5 text-xs font-medium text-slate-500">{STAGE_LABELS[lead.stage]}</p>
          </div>
          {value && (
            <div className="shrink-0 text-right">
              <p className="text-lg font-bold tabular-nums text-slate-900 sm:text-xl">{value}</p>
              <p className="text-[11px] uppercase tracking-wide text-slate-500">Project value</p>
            </div>
          )}
        </div>

        {/* Level 2: why it matters */}
        <p className="text-sm text-slate-700">
          <span className="font-medium text-slate-900">Why it matters: </span>
          {reasons.join(" · ")}
        </p>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-slate-500">Open for:</span>
          <ul className="flex flex-wrap gap-1.5" aria-label="Trades with no permit filed yet">
            {lead.trades.map((t) => (
              <li
                key={t.lead_id}
                className="rounded-full bg-primary-100 px-2.5 py-0.5 text-xs font-medium text-primary-800 ring-1 ring-primary-300"
              >
                {TRADE_LABELS[t.trade]}
              </li>
            ))}
          </ul>
        </div>

        {lead.scope && (
          <p className="flex gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-800">
            <FileText aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
            <span className="line-clamp-2">
              <span className="font-medium">Scope: </span>
              {lead.scope}
            </span>
          </p>
        )}

        {/* Level 3: evidence on demand */}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-1 rounded text-sm font-medium text-primary-700 hover:text-primary-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
        >
          {open ? "Hide evidence" : "Show evidence & details"}
          <ChevronDown aria-hidden className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>

        {open && (
          <div id={panelId} className="space-y-4 border-t border-slate-200 pt-4">
            <p className="text-sm text-slate-700">{STAGE_DESCRIPTIONS[lead.stage]}</p>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
              <Fact label="Building size" value={lead.area_sqft ? `${Math.round(lead.area_sqft).toLocaleString()} sq ft` : null} />
              <Fact label="Contractor on file" value={lead.contractor} />
              <Fact label="Signal date" value={formatDate(lead.signal_date)} />
              <Fact label="ZIP" value={lead.zip_code} />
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
                        {SOURCE_LABELS[e.source]} · <span className="font-mono">{e.permit_number}</span>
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
