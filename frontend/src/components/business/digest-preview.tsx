"use client";

import { Mail } from "lucide-react";
import { usePermits, useFeedPreferences } from "@/lib/hooks";
import { ALERT_THRESHOLD, scoreProject } from "@/lib/relevance";
import { STAGE_LABELS } from "@/lib/validators";
import { formatCompactUsd } from "@/lib/format";
import { EmptyState, ListSkeleton } from "./states";

export function DigestPreview() {
  const { prefs, ready } = useFeedPreferences();
  const { data, isLoading } = usePermits();

  if (isLoading || !ready) return <ListSkeleton rows={2} />;

  const items = (data?.permits ?? [])
    .map((permit) => ({ permit, relevance: scoreProject(permit, prefs) }))
    .filter((i) => i.relevance.score >= ALERT_THRESHOLD)
    .sort((a, b) => b.relevance.score - a.relevance.score);

  return (
    <div className="mx-auto max-w-2xl overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm">
      <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
        <Mail aria-hidden className="h-4 w-4" />
        <span>
          <span className="font-medium text-slate-900">From:</span> MinLane · <span className="font-medium text-slate-900">7:00 AM</span> ·{" "}
          {items.length} new match{items.length === 1 ? "" : "es"} for your trades
        </span>
      </div>
      <div className="space-y-5 p-5">
        <h2 className="text-xl font-semibold text-slate-900">Your morning brief</h2>
        {items.length === 0 ? (
          <EmptyState title="Quiet morning" body="Nothing scored 7+ for your trades, so we would not email you today." />
        ) : (
          <ol className="space-y-4">
            {items.map(({ permit, relevance }) => (
              <li key={permit.id} className="border-b border-slate-100 pb-4 last:border-0 last:pb-0">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-semibold text-slate-900">{permit.project_title}</p>
                  <p className="shrink-0 text-sm font-bold tabular-nums text-slate-900">
                    {formatCompactUsd(permit.estimated_valuation_usd) ?? ""}
                  </p>
                </div>
                <p className="text-sm text-slate-600">
                  {permit.jurisdiction} · {STAGE_LABELS[permit.stage]} · Relevance {relevance.score}/10
                </p>
                <p className="mt-1 text-sm text-slate-700">{relevance.reasons.join(" · ")}</p>
              </li>
            ))}
          </ol>
        )}
        <p className="border-t border-slate-200 pt-3 text-xs text-slate-500">
          You only get an email when a project scores {ALERT_THRESHOLD}+ for your trades.
        </p>
      </div>
    </div>
  );
}
