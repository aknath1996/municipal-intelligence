"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { usePermits } from "@/lib/hooks";
import { PERMIT_STAGES, STAGE_LABELS } from "@/lib/validators";
import { PermitCard } from "./permit-card";
import { EmptyState, ErrorState, ListSkeleton } from "./states";

const JURISDICTIONS = ["Coppell, TX", "Carrollton, TX"];
const selectClass =
  "block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600";

export function Browse() {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [jurisdiction, setJurisdiction] = useState("");
  const [stage, setStage] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const { data, isLoading, error, refetch } = usePermits({
    q: debounced || undefined,
    jurisdiction: jurisdiction || undefined,
    stage: stage || undefined,
  });

  const hasFilters = Boolean(debounced || jurisdiction || stage);
  const clear = () => {
    setQuery("");
    setJurisdiction("");
    setStage("");
  };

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
              placeholder="Title, address or case number"
              className={`${selectClass} pl-9`}
            />
          </div>
        </div>
        <div>
          <label htmlFor="jurisdiction" className="mb-1 block text-sm font-medium text-slate-700">
            City
          </label>
          <select id="jurisdiction" value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} className={selectClass}>
            <option value="">All cities</option>
            {JURISDICTIONS.map((j) => (
              <option key={j}>{j}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="stage" className="mb-1 block text-sm font-medium text-slate-700">
            Stage
          </label>
          <select id="stage" value={stage} onChange={(e) => setStage(e.target.value)} className={selectClass}>
            <option value="">All stages</option>
            {PERMIT_STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABELS[s]}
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

      {error ? (
        <ErrorState onRetry={() => refetch()} />
      ) : isLoading ? (
        <ListSkeleton />
      ) : !data || data.permits.length === 0 ? (
        <EmptyState title="No projects match" body="Try a different search or clear your filters." />
      ) : (
        <>
          <p className="text-sm text-slate-600" aria-live="polite">
            {data.total} project{data.total > 1 ? "s" : ""}
          </p>
          <div className="space-y-4">
            {data.permits.map((permit) => (
              <PermitCard key={permit.id ?? permit.case_or_permit_id} permit={permit} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
