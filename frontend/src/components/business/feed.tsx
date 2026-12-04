"use client";

import { useMemo, useState } from "react";
import { usePermits, useFeedPreferences } from "@/lib/hooks";
import { ALERT_THRESHOLD, scoreProject } from "@/lib/relevance";
import { TRADE_LABELS } from "@/lib/validators";
import { PermitCard } from "./permit-card";
import { TradePicker } from "./trade-picker";
import { ListSkeleton, EmptyState, ErrorState } from "./states";

export function Feed() {
  const { prefs, update, ready } = useFeedPreferences();
  const { data, isLoading, error, refetch } = usePermits();
  const [showLower, setShowLower] = useState(false);
  const [editing, setEditing] = useState(false);

  const scored = useMemo(() => {
    const items = (data?.permits ?? []).map((permit) => ({
      permit,
      relevance: scoreProject(permit, prefs),
    }));
    return items.sort((a, b) => b.relevance.score - a.relevance.score);
  }, [data, prefs]);

  const top = scored.filter((s) => s.relevance.score >= ALERT_THRESHOLD);
  const lower = scored.filter((s) => s.relevance.score < ALERT_THRESHOLD);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        {editing || prefs.trades.length === 0 ? (
          <>
            <TradePicker
              selected={prefs.trades}
              onChange={(trades) => update({ ...prefs, trades })}
            />
            <div className="mt-3 flex items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Saved on this device. Your 7:00 AM digest uses the same picks.
              </p>
              {prefs.trades.length > 0 && (
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="rounded-lg bg-primary-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2"
                >
                  Done
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-sm text-slate-600">Ranked for:</span>
            <ul className="flex flex-wrap gap-1.5">
              {prefs.trades.map((t) => (
                <li key={t} className="rounded-full bg-primary-100 px-2.5 py-0.5 text-xs font-medium text-primary-800">
                  {TRADE_LABELS[t] ?? t}
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="ml-auto rounded text-sm font-medium text-primary-700 hover:text-primary-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
            >
              Edit trades
            </button>
          </div>
        )}
      </section>

      {error ? (
        <ErrorState onRetry={() => refetch()} />
      ) : isLoading || !ready ? (
        <ListSkeleton />
      ) : prefs.trades.length === 0 ? (
        <EmptyState
          title="Pick at least one trade"
          body="Choose what you bid on above and we will rank every new project for you."
        />
      ) : (
        <>
          <section aria-labelledby="top-matches">
            <h2 id="top-matches" className="mb-3 text-lg font-semibold text-slate-900">
              Top matches{" "}
              <span className="text-sm font-normal text-slate-500">
                ({top.length} scoring {ALERT_THRESHOLD}+ of 10)
              </span>
            </h2>
            {top.length === 0 ? (
              <EmptyState
                title="Nothing strong today"
                body="No new project scores high enough for your trades. We only alert you when it is worth your time."
              />
            ) : (
              <div className="space-y-4">
                {top.map(({ permit, relevance }) => (
                  <PermitCard key={permit.id ?? permit.case_or_permit_id} permit={permit} relevance={relevance} />
                ))}
              </div>
            )}
          </section>

          {lower.length > 0 && (
            <section aria-labelledby="lower-matches">
              <h2 id="lower-matches" className="sr-only">
                Lower relevance projects
              </h2>
              <button
                type="button"
                aria-expanded={showLower}
                onClick={() => setShowLower((v) => !v)}
                className="text-sm font-medium text-primary-700 hover:text-primary-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
              >
                {showLower ? "Hide" : "Show"} {lower.length} lower-relevance project
                {lower.length > 1 ? "s" : ""}
              </button>
              {showLower && (
                <div className="mt-3 space-y-4">
                  {lower.map(({ permit, relevance }) => (
                    <PermitCard key={permit.id ?? permit.case_or_permit_id} permit={permit} relevance={relevance} />
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
