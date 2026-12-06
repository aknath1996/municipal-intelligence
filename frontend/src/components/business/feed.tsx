"use client";

import Link from "next/link";
import { useState } from "react";
import { useAccount, useLeads, useUpdateTrades } from "@/lib/hooks";
import { ALERT_THRESHOLD } from "@/lib/priority";
import { TRADE_LABELS, Trade } from "@/lib/validators";
import { LeadCard } from "./lead-card";
import { TradePicker } from "./trade-picker";
import { EmptyState, ErrorState, ListSkeleton } from "./states";

const TOP_LIMIT = 50;

export function Feed() {
  const account = useAccount();
  const top = useLeads({ minPriority: ALERT_THRESHOLD, limit: TOP_LIMIT }, account.isSuccess);
  const all = useLeads({ limit: 1 }, account.isSuccess);
  const save = useUpdateTrades();
  const [draft, setDraft] = useState<Trade[] | null>(null);

  if (account.error) return <ErrorState error={account.error} onRetry={() => account.refetch()} />;
  if (account.isLoading || !account.data) return <ListSkeleton />;

  const trades = account.data.trades;
  const editing = draft !== null || trades.length === 0;
  const picked = draft ?? trades;

  const onSave = () =>
    save.mutate(picked, { onSuccess: () => setDraft(null) });

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        {editing ? (
          <>
            <TradePicker selected={picked} onChange={setDraft} disabled={save.isPending} />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Saved to your company account ({account.data.tenant_name}); your daily digest uses the same trades.
              </p>
              <div className="flex gap-2">
                {trades.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDraft(null)}
                    className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSave}
                  disabled={picked.length === 0 || save.isPending}
                  className="rounded-lg bg-primary-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2 disabled:opacity-60"
                >
                  {save.isPending ? "Saving…" : "Save"}
                </button>
              </div>
            </div>
            {save.error && (
              <p role="alert" className="mt-2 text-sm text-red-700">
                {save.error instanceof Error ? save.error.message : "Could not save your trades."}
              </p>
            )}
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-sm text-slate-600">Leads for:</span>
            <ul className="flex flex-wrap gap-1.5">
              {trades.map((t) => (
                <li key={t} className="rounded-full bg-primary-100 px-2.5 py-0.5 text-xs font-medium text-primary-800">
                  {TRADE_LABELS[t]}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setDraft(trades)}
              className="ml-auto rounded text-sm font-medium text-primary-700 hover:text-primary-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
            >
              Edit trades
            </button>
          </div>
        )}
      </section>

      {top.error ? (
        <ErrorState error={top.error} onRetry={() => top.refetch()} />
      ) : top.isLoading || !top.data ? (
        <ListSkeleton />
      ) : (
        <section aria-labelledby="top-matches" className="space-y-4">
          <h2 id="top-matches" className="text-lg font-semibold text-slate-900">
            Top leads{" "}
            <span className="text-sm font-normal text-slate-500">
              ({top.data.total} scoring {ALERT_THRESHOLD}+ of 100)
            </span>
          </h2>
          {top.data.projects.length === 0 ? (
            <EmptyState
              title="Nothing strong right now"
              body="No open job scores high enough for your trades today. Browse every lead below."
            />
          ) : (
            top.data.projects.map((lead) => <LeadCard key={lead.project_id} lead={lead} />)
          )}
          {all.data && all.data.total > top.data.projects.length && (
            <Link
              href="/permits"
              className="inline-block text-sm font-medium text-primary-700 hover:text-primary-800"
            >
              Browse all {all.data.total} open jobs →
            </Link>
          )}
        </section>
      )}
    </div>
  );
}
