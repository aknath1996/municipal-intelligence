"use client";

import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { formatCompactUsd, formatDate } from "@/lib/format";
import type { PublicPreviewItem } from "@/server/public-stats";

const MASKED_TDLR_SUFFIXES = ["Architects", "Design Group", "Development LP"];
const MASKED_GC_SUFFIXES = ["Construction LP", "Builders LLC", "General Contractors"];

function maskedEntityLabel(isTdlr: boolean, idx: number): string {
  const list = isTdlr ? MASKED_TDLR_SUFFIXES : MASKED_GC_SUFFIXES;
  return `████████ ${list[idx % list.length]}`;
}

export function PublicPreviewStrip({
  initialItems,
  embedded = false,
}: {
  initialItems: PublicPreviewItem[];
  embedded?: boolean;
}) {
  const [items, setItems] = useState<PublicPreviewItem[]>(initialItems);

  useEffect(() => {
    if (initialItems.length > 0) return;
    let cancelled = false;
    fetch("/api/public-preview")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { items?: PublicPreviewItem[] } | null) => {
        if (!cancelled && data?.items?.length) setItems(data.items);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [initialItems.length]);

  if (items.length === 0) return null;

  const tableCard = (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-2 text-[11px]">
        <span className="font-bold uppercase tracking-wider text-slate-600">
          Live Texas Feed · Real commercial filings from today&rsquo;s sync
        </span>
        <span className="text-slate-500">GC contacts unlocked in 7-day trial</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <th scope="col" className="px-4 py-3 sm:px-5">Project / Scope</th>
              <th scope="col" className="px-4 py-3">City &amp; Value</th>
              <th scope="col" className="px-4 py-3">Stage &amp; Date</th>
              <th scope="col" className="px-4 py-3 sm:px-5">GC Contact</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((item, idx) => {
              const value = formatCompactUsd(item.estimated_value);
              const sqft = item.sqft ? `${Math.round(item.sqft).toLocaleString()} sq ft` : null;
              const isTdlr = item.source === "TDLR Pre-Permit";
              return (
                <tr key={`${item.project_title}-${idx}`} className="align-top hover:bg-slate-50/60">
                  <td className="px-4 py-3.5 font-semibold text-slate-900 sm:px-5">
                    {item.project_title}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 text-slate-700">
                    <p className="font-medium text-slate-900">
                      {item.city}, TX{item.zip_code ? ` ${item.zip_code}` : ""}
                    </p>
                    <p className="text-xs text-slate-500">
                      {[value, sqft].filter(Boolean).join(" · ") || "Commercial"}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        isTdlr ? "bg-sky-100 text-sky-900" : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {item.source}
                    </span>
                    <p className="mt-1 text-xs text-slate-500">{formatDate(item.filed_date)}</p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3.5 sm:px-5">
                    <div className="flex flex-col items-start gap-1">
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-100 px-2.5 py-1 font-mono text-xs text-slate-500 select-none">
                        <Lock aria-hidden className="h-3 w-3 shrink-0 text-slate-400" />
                        <span className="blur-[2px]">{maskedEntityLabel(isTdlr, idx)}</span>
                      </span>
                      <a
                        href="#pricing"
                        className="text-xs font-semibold text-primary-700 hover:text-primary-800 hover:underline underline-offset-2"
                      >
                        Unlock in free trial &rarr;
                      </a>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );

  if (embedded) return tableCard;

  return (
    <section aria-labelledby="fresh-feed-title" className="pt-8">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 id="fresh-feed-title" className="text-2xl font-bold text-slate-900">
            Fresh From Our Texas Feed This Week
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Real commercial filings pulled from our live database—GC contacts unlocked inside your free trial.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden /> Live Texas feed
        </span>
      </div>
      {tableCard}
    </section>
  );
}
