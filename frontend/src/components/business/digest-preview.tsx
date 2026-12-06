"use client";

import { Mail } from "lucide-react";
import { useAccount, useLeads } from "@/lib/hooks";
import { ALERT_THRESHOLD } from "@/lib/priority";
import { STAGE_LABELS, TRADE_LABELS } from "@/lib/validators";
import { formatCompactUsd } from "@/lib/format";
import { EmptyState, ErrorState, ListSkeleton } from "./states";

const DIGEST_LIMIT = 10;

export function DigestPreview() {
  const account = useAccount();
  const leads = useLeads({ view: "inbox", minPriority: ALERT_THRESHOLD, limit: DIGEST_LIMIT }, account.isSuccess);

  const error = account.error ?? leads.error;
  if (error) return <ErrorState error={error} onRetry={() => (account.error ? account.refetch() : leads.refetch())} />;
  if (!account.data || !leads.data) return <ListSkeleton rows={2} />;

  const { projects, total } = leads.data;

  return (
    <div className="mx-auto max-w-2xl overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm">
      <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
        <Mail aria-hidden className="h-4 w-4" />
        <span>
          <span className="font-medium text-slate-900">From:</span> MinLane ·{" "}
          <span className="font-medium text-slate-900">7:00 AM</span> · {total} open job{total === 1 ? "" : "s"} for{" "}
          {account.data.tenant_name}
        </span>
      </div>
      <div className="space-y-5 p-5">
        <h2 className="text-xl font-semibold text-slate-900">Your morning brief</h2>
        {projects.length === 0 ? (
          <EmptyState title="Quiet morning" body={`Nothing scored ${ALERT_THRESHOLD}+ for your trades, so we would not email you today.`} />
        ) : (
          <ol className="space-y-4">
            {projects.map((lead) => (
              <li key={lead.project_id} className="border-b border-slate-100 pb-4 last:border-0 last:pb-0">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-semibold text-slate-900">{lead.title}</p>
                  <p className="shrink-0 text-sm font-bold tabular-nums text-slate-900">
                    {formatCompactUsd(lead.value_usd) ?? ""}
                  </p>
                </div>
                <p className="text-sm text-slate-600">
                  {lead.address} · {STAGE_LABELS[lead.stage]} · Priority {lead.priority}
                </p>
                <p className="mt-1 text-sm text-slate-700">
                  Open for {lead.trades.map((t) => TRADE_LABELS[t.trade]).join(", ")}
                </p>
              </li>
            ))}
          </ol>
        )}
        <p className="border-t border-slate-200 pt-3 text-xs text-slate-500">
          Shows up to {DIGEST_LIMIT} jobs scoring {ALERT_THRESHOLD}+ for your trades. Email delivery is not switched on yet.
        </p>
      </div>
    </div>
  );
}
