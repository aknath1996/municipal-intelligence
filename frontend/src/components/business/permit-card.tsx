"use client";

import { useId, useState } from "react";
import { ChevronDown, ExternalLink, MapPin, TriangleAlert } from "lucide-react";
import { ExtractedProject, STAGE_LABELS, TRADE_LABELS } from "@/lib/validators";
import { RelevanceResult } from "@/lib/relevance";
import { confidenceLabel, formatCompactUsd, formatRelativeDays } from "@/lib/format";
import { RelevanceBadge } from "./relevance-badge";

interface PermitCardProps {
  permit: ExtractedProject;
  relevance?: RelevanceResult;
}

export function PermitCard({ permit, relevance }: PermitCardProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const value = formatCompactUsd(permit.estimated_valuation_usd);
  const posted = formatRelativeDays(permit.created_at);
  const matched = new Set(relevance?.matchedTrades ?? []);

  return (
    <article className="rounded-xl border border-slate-200 bg-white shadow-sm transition-shadow hover:shadow-md">
      <div className="space-y-3 p-4 sm:p-5">
        {/* Level 1: decide in three seconds */}
        <div className="flex items-start gap-4">
          {relevance && <RelevanceBadge score={relevance.score} />}
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold leading-snug text-slate-900 sm:text-lg">
              {permit.project_title}
            </h3>
            <p className="mt-0.5 flex items-center gap-1 text-sm text-slate-600">
              <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{permit.site_address_or_intersection}</span>
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              {permit.jurisdiction} · {STAGE_LABELS[permit.stage]}
              {posted && ` · ${posted}`}
            </p>
          </div>
          {value && (
            <div className="shrink-0 text-right">
              <p className="text-lg font-bold tabular-nums text-slate-900 sm:text-xl">{value}</p>
              <p className="text-[11px] uppercase tracking-wide text-slate-500">Est. value</p>
            </div>
          )}
        </div>

        {/* Level 2: why it matters */}
        {relevance && relevance.reasons.length > 0 && (
          <p className="text-sm text-slate-700">
            <span className="font-medium text-slate-900">Why it matters: </span>
            {relevance.reasons.join(" · ")}
          </p>
        )}

        <ul className="flex flex-wrap gap-1.5" aria-label="Trade triggers">
          {permit.trade_triggers.map((t) => (
            <li
              key={t}
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                matched.has(t)
                  ? "bg-primary-100 text-primary-800 ring-1 ring-primary-300"
                  : "bg-slate-100 text-slate-700"
              }`}
            >
              {TRADE_LABELS[t] ?? t}
              {matched.has(t) && <span className="sr-only"> (matches your trades)</span>}
            </li>
          ))}
        </ul>

        {permit.hidden_constraints_and_notes && (
          <p className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950">
            <TriangleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span className="line-clamp-2">
              <span className="font-medium">Fine print: </span>
              {permit.hidden_constraints_and_notes}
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
          <ChevronDown
            aria-hidden
            className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </button>

        {open && (
          <div id={panelId} className="space-y-4 border-t border-slate-200 pt-4">
            <figure>
              <figcaption className="mb-1 text-xs font-medium uppercase tracking-wide text-slate-500">
                Exact text from the document · page{permit.source_page_numbers.length > 1 ? "s" : ""}{" "}
                {permit.source_page_numbers.join(", ")}
              </figcaption>
              <blockquote className="border-l-4 border-primary-300 bg-slate-50 px-3 py-2 text-sm italic text-slate-800">
                “{permit.verbatim_quote}”
              </blockquote>
            </figure>

            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
              <Fact label="Case / permit ID" value={permit.case_or_permit_id} mono />
              <Fact label="Acreage" value={permit.acreage ? `${permit.acreage} ac` : null} />
              <Fact
                label="Building size"
                value={permit.building_sqft ? `${permit.building_sqft.toLocaleString()} sq ft` : null}
              />
              <Fact label="Applicant" value={permit.applicant_or_consultant ?? null} />
            </dl>

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p className="text-slate-600">
                Extraction confidence:{" "}
                <span className="font-medium text-slate-900">
                  {confidenceLabel(permit.confidence_score)} (
                  {Math.round(permit.confidence_score * 100)}%)
                </span>
              </p>
              {permit.source_url ? (
                <a
                  href={permit.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-primary-700 hover:text-primary-800"
                >
                  Open source document <ExternalLink aria-hidden className="h-3.5 w-3.5" />
                </a>
              ) : (
                <span className="text-slate-500">Sample record: no source document</span>
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

function Fact({ label, value, mono }: { label: string; value: string | null; mono?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={`text-slate-900 ${mono ? "font-mono text-xs" : ""}`}>
        {value ?? <span className="text-slate-400">Not stated</span>}
      </dd>
    </div>
  );
}
