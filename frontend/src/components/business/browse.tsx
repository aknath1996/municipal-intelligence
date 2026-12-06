"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { useAccount, useLeadPages } from "@/lib/hooks";
import { LEAD_STAGES, LeadStage, STAGE_LABELS, TRADE_LABELS, TRADES, Trade } from "@/lib/validators";
import { LeadCard } from "./lead-card";
import { EmptyState, ErrorState, ListSkeleton } from "./states";

const fieldClass =
  "block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600";

export function Browse() {
  const account = useAccount();
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [stage, setStage] = useState<LeadStage | "">("");
  const [trade, setTrade] = useState<Trade | "">("");

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const pages = useLeadPages(
    { q: debounced || undefined, stage: stage || undefined, trade: trade || undefined },
    account.isSuccess
  );

  const hasFilters = Boolean(debounced || stage || trade);
  const clear = () => {
    setQuery("");
    setStage("");
    setTrade("");
  };

  if (account.error) return <ErrorState error={account.error} onRetry={() => account.refetch()} />;

  const leads = pages.data?.pages.flatMap((p) => p.projects) ?? [];
  const total = pages.data?.pages[0]?.total ?? 0;
  const subscribed = account.data?.trades ?? [];

  return (
    <div className="space-y-5">
      <form
        role="search"
        onSubmit={(e) => e.preventDefault()}
        className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end"
      >
        <div>
          <label htmlFor="q" className="mb-1 block text-sm font-medium text-slate-700">
            Search
          </label>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="q"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Address, project name or permit #"
              className={`${fieldClass} pl-9`}
            />
          </div>
        </div>
        <div>
          <label htmlFor="stage" className="mb-1 block text-sm font-medium text-slate-700">
            Stage
          </label>
          <select id="stage" value={stage} onChange={(e) => setStage(e.target.value as LeadStage | "")} className={fieldClass}>
            <option value="">All stages</option>
            {LEAD_STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="trade" className="mb-1 block text-sm font-medium text-slate-700">
            Trade
          </label>
          <select id="trade" value={trade} onChange={(e) => setTrade(e.target.value as Trade | "")} className={fieldClass}>
            <option value="">All my trades</option>
            {TRADES.filter((t) => subscribed.includes(t)).map((t) => (
              <option key={t} value={t}>
                {TRADE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={clear}
          disabled={!hasFilters}
          className="rounded-lg px-3 py-2 text-sm font-medium text-primary-700 hover:bg-primary-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 disabled:text-slate-400 disabled:hover:bg-transparent"
        >
          Clear
        </button>
      </form>

      {pages.error ? (
        <ErrorState error={pages.error} onRetry={() => pages.refetch()} />
      ) : pages.isLoading || account.isLoading ? (
        <ListSkeleton />
      ) : leads.length === 0 ? (
        <EmptyState title="No leads match" body="Try a different search or clear your filters." />
      ) : (
        <>
          <p className="text-sm text-slate-600" aria-live="polite">
            Showing {leads.length} of {total} open job{total === 1 ? "" : "s"}, highest priority first
          </p>
          <div className="space-y-4">
            {leads.map((lead) => (
              <LeadCard key={lead.project_id} lead={lead} />
            ))}
          </div>
          {pages.hasNextPage && (
            <button
              type="button"
              onClick={() => pages.fetchNextPage()}
              disabled={pages.isFetchingNextPage}
              className="w-full rounded-lg border border-slate-300 bg-white py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {pages.isFetchingNextPage ? "Loading…" : "Load more"}
            </button>
          )}
        </>
      )}
    </div>
  );
}
