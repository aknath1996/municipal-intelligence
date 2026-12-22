"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CreditCard, Download, Inbox, List, Lock, Map as MapIcon, Search, Sparkles, Undo2 } from "lucide-react";
import { useAccount, useLeadCounts, useLeadPages, useSetOutreachProfile, useSetServiceArea, useSetStatus, useUpdateTrades } from "@/lib/hooks";
import {
  Account,
  LEAD_STAGES,
  LEAD_VIEWS,
  LeadFilters,
  LeadProject,
  LeadStage,
  LeadStatus,
  LeadView,
  OUTREACH_FILTER_LABELS,
  OUTREACH_FILTERS,
  OUTREACH_PROFILE_MAX,
  SIZE_BAND_LABELS,
  SIZE_BANDS,
  SizeBand,
  STATUS_LABELS,
  TRADE_LABELS,
  TRADES,
  Trade,
  VIEW_LABELS,
} from "@/lib/validators";
import { CityPicker, cityListLabel } from "./city-picker";
import { LeadCard } from "./lead-card";
import { PartnerRfqDesk } from "@/components/rfq/partner-rfq-desk";
import { LeadMap } from "./lead-map";
import { LicenseBadge } from "./onboarding";
import { SubscriptionBar } from "./subscription-bar";
import { TradePicker } from "./trade-picker";
import { EmptyState, ErrorState, ListSkeleton } from "./states";

const BID_TIMING_LABELS: Record<LeadStage, string> = {
  EARLY_TDLR_REGISTRATION: "Early Bid Window (TDLR)",
  MISSING_TRADE_PERMIT: "Open Trade Scope (No MEP)",
  NEW_COMMERCIAL_PERMIT: "Building Permit Filed",
};

const CITY_SEARCH_TOKENS: Record<string, string> = {
  dallas: "Dallas, TX",
  "fort worth": "Fort Worth, TX",
  ftworth: "Fort Worth, TX",
  plano: "Plano, TX",
  frisco: "Frisco, TX",
  mckinney: "McKinney, TX",
  allen: "Allen, TX",
  arlington: "Arlington, TX",
  richardson: "Richardson, TX",
  irving: "Irving, TX",
  austin: "Austin, TX",
  "san antonio": "San Antonio, TX",
  sanantonio: "San Antonio, TX",
  houston: "Houston, TX",
  "el paso": "El Paso, TX",
  elpaso: "El Paso, TX",
};

function parseSmartLeadQuery(raw: string): {
  text: string;
  city?: string;
  trade?: Trade;
  stage?: LeadStage;
  sizeBand?: SizeBand;
} {
  let text = raw.trim();
  if (!text) return { text: "" };

  let city: string | undefined;
  for (const [alias, full] of Object.entries(CITY_SEARCH_TOKENS)) {
    const re = new RegExp(`\\b${alias}\\b`, "i");
    if (re.test(text)) {
      city = full;
      text = text.replace(re, " ");
      break;
    }
  }

  let trade: Trade | undefined;
  if (/\bhvac\b/i.test(text)) {
    trade = "COMMERCIAL_HVAC";
    text = text.replace(/\bhvac\b/i, " ");
  } else if (/\b(?:electrical|electric)\b/i.test(text)) {
    trade = "ELECTRICAL_UPGRADE";
    text = text.replace(/\b(?:electrical|electric)\b/i, " ");
  } else if (/\b(?:plumbing|plumb)\b/i.test(text)) {
    trade = "PLUMBING";
    text = text.replace(/\b(?:plumbing|plumb)\b/i, " ");
  }

  let stage: LeadStage | undefined;
  if (/\b(?:tdlr|early)\b/i.test(text)) {
    stage = "EARLY_TDLR_REGISTRATION";
    text = text.replace(/\b(?:tdlr|early)\b/i, " ");
  }

  let sizeBand: SizeBand | undefined;
  const valMatch = text.match(/>=?\s*\$?(\d+(?:\.\d+)?)\s*([km])?\b/i);
  if (valMatch) {
    const num = Number(valMatch[1]);
    const mult = valMatch[2]?.toLowerCase() === "m" ? 1_000_000 : valMatch[2]?.toLowerCase() === "k" ? 1_000 : 1;
    const usd = num * mult;
    if (usd >= 5_000_000) sizeBand = "MEGA";
    else if (usd >= 500_000) sizeBand = "LARGE";
    else if (usd >= 100_000) sizeBand = "CORE";
    text = text.replace(valMatch[0], " ");
  }

  return { text: text.replace(/\s+/g, " ").trim(), city, trade, stage, sizeBand };
}

function exportWorkedLeadsCsv(leads: LeadProject[]) {
  const esc = (v: unknown) => {
    const s = String(v ?? "").replace(/"/g, '""');
    return /[",\n\r]/.test(s) ? `"${s}"` : s;
  };
  const header = [
    "Project ID",
    "Status",
    "Title",
    "City",
    "Address",
    "Value USD",
    "Sq Ft",
    "Stage",
    "Trades",
    "Score",
    "GC / Party",
    "Phone",
    "Bid Desk Email",
    "Call Note",
  ];
  const rows = leads.map((l) => {
    const gc = l.project_parties?.[0];
    return [
      l.project_id,
      l.status,
      l.title,
      l.jurisdiction,
      l.address,
      l.value_usd ?? "",
      l.area_sqft ?? "",
      l.stage,
      l.trades.map((t) => TRADE_LABELS[t.trade]).join("; "),
      l.priority,
      gc?.name ?? l.contractor ?? "",
      gc?.estimating_phone ?? gc?.phone ?? "",
      gc?.estimating_email ?? "",
      l.note ?? "",
    ];
  });
  const csv = [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `minlane-worked-pipeline-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

const fieldClass =
  "block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600";

const EMPTY_COPY: Record<LeadView, { title: string; body: string }> = {
  inbox: { title: "No matching leads", body: "Try clearing your filters or check back after the next data refresh." },
  saved: { title: "Nothing saved yet", body: "Tap Save on a job in your inbox to keep it here." },
  active: { title: "No jobs in progress", body: "Move a job to Contacted or Bidding to track it here." },
  closed: { title: "No closed jobs yet", body: "Jobs you mark Won or Lost appear here." },
  dismissed: { title: "Nothing dismissed", body: "Jobs you mark Not a fit are kept here." },
};

interface Toast {
  projectId: string;
  previous: LeadStatus;
  next: LeadStatus;
  title: string;
}

export function LeadsWorkspace() {
  const account = useAccount();
  const ready = account.isSuccess;
  const counts = useLeadCounts(ready);
  const setStatus = useSetStatus();

  const [view, setView] = useState<LeadView>("inbox");
  const [mode, setMode] = useState<"list" | "map">("list");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [stage, setStage] = useState<LeadStage | "">("");
  const [outreach, setOutreach] = useState<LeadFilters["outreach"]>();
  const [trade, setTrade] = useState<Trade | "">("");
  const [city, setCity] = useState("");
  const [sizeBand, setSizeBand] = useState<SizeBand | "">("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showRfqDesk, setShowRfqDesk] = useState(false);
  const [rfqCount, setRfqCount] = useState(0);
  const [rfqIsAdmin, setRfqIsAdmin] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!ready) return;
    fetch("/api/rfq")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setRfqCount(Array.isArray(d.rfqs) ? d.rfqs.length : 0);
        setRfqIsAdmin(Boolean(d.isAdmin));
      })
      .catch(() => {});
  }, [ready]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const smart = useMemo(() => parseSmartLeadQuery(debounced), [debounced]);

  const pages = useLeadPages(
    {
      view,
      outreach: view === "inbox" ? outreach : undefined,
      q: smart.text || undefined,
      stage: stage || smart.stage || undefined,
      trade: trade || smart.trade || undefined,
      city: city || smart.city || undefined,
      sizeBand: sizeBand || smart.sizeBand || undefined,
    },
    ready
  );
  const leads = useMemo(() => pages.data?.pages.flatMap((p) => p.projects) ?? [], [pages.data]);
  const total = pages.data?.pages[0]?.total ?? 0;
  const isGated = pages.data?.pages[0]?.gated ?? false;
  const gatedTotal = pages.data?.pages[0]?.gated_total ?? 0;

  if (account.error) return <ErrorState error={account.error} onRetry={() => account.refetch()} />;
  if (!account.data) return <ListSkeleton />;

  const change = (projectId: string, title: string, previous: LeadStatus, next: LeadStatus) =>
    setStatus.mutate(
      { projectId, status: next },
      { onSuccess: () => setToast({ projectId, previous, next, title }) }
    );

  const selected = leads.find((l) => l.project_id === selectedId) ?? null;
  const unmapped = leads.filter((l) => l.latitude === null).length;
  const { coverage, cities } = account.data;
  const cityOptions = cities === null ? coverage : coverage.filter((c) => cities.includes(c.jurisdiction));
  const showCity = cityOptions.length > 1;
  const canExportWorked = account.data.plan_status === "ACTIVE" && view !== "inbox" && view !== "dismissed" && leads.length > 0;

  return (
    <div className="space-y-5">
      {account.data.plan_status !== "ACTIVE" && <SubscriptionBar account={account.data} />}

      {counts.data && (
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([
            { key: "inbox", label: "Open Inbox", val: counts.data.inbox, accent: "text-slate-950" },
            { key: "saved", label: "Saved / Tracking", val: counts.data.saved, accent: "text-primary-800" },
            { key: "active", label: "Contacted & Bidding", val: counts.data.active, accent: "text-amber-700" },
            { key: "closed", label: "Won / Closed", val: counts.data.closed, accent: "text-emerald-700" },
          ] as const).map((card) => (
            <button
              key={card.key}
              type="button"
              onClick={() => {
                setView(card.key);
                setSelectedId(null);
              }}
              className={`rounded-xl border bg-white p-3.5 text-left transition hover:border-primary-300 ${
                view === card.key ? "border-primary-500 ring-1 ring-primary-200" : "border-slate-200"
              }`}
            >
              <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{card.label}</dt>
              <dd className={`mt-1 text-2xl font-bold tabular-nums ${card.accent}`}>{card.val.toLocaleString()}</dd>
            </button>
          ))}
        </dl>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
        <p className="flex flex-wrap items-center gap-x-2">
          <span>
            {account.data.tenant_name} · {account.data.trades.map((t) => TRADE_LABELS[t]).join(", ")} ·{" "}
            {cityListLabel(coverage, cities)}
          </span>
          <Link href="/settings" className="font-medium text-primary-700 underline underline-offset-2">Change in Settings</Link>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {(rfqIsAdmin || rfqCount > 0) && (
            <button
              type="button"
              onClick={() => setShowRfqDesk((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950 hover:bg-amber-100"
            >
              <Inbox aria-hidden className="h-3.5 w-3.5" />
              {showRfqDesk ? "Close GC Quote Desk" : `Inbound GC Bids (${rfqCount})`}
            </button>
          )}
          {canExportWorked ? (
            <button
              type="button"
              onClick={() => exportWorkedLeadsCsv(leads)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Download aria-hidden className="h-3.5 w-3.5" /> Export worked pipeline CSV ({leads.length})
            </button>
          ) : (
            view !== "inbox" && view !== "dismissed" && leads.length > 0 && (
              <span className="text-xs text-slate-500">Worked-pipeline CSV export unlocks on Active plan</span>
            )
          )}
        </div>
      </div>

      {showRfqDesk && (
        <PartnerRfqDesk
          onCountChange={(n, admin) => {
            setRfqCount(n);
            setRfqIsAdmin(admin);
          }}
        />
      )}

      <div role="tablist" aria-label="Lead status" className="flex gap-1 overflow-x-auto border-b border-slate-200">
        {LEAD_VIEWS.map((v) => {
          const active = v === view;
          return (
            <button
              key={v}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => {
                setView(v);
                setSelectedId(null);
              }}
              className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 ${
                active ? "border-primary-600 text-primary-800" : "border-transparent text-slate-600 hover:text-slate-900"
              }`}
            >
              {VIEW_LABELS[v]}
              {counts.data && (
                <span
                  className={`ml-1.5 rounded-full px-1.5 py-0.5 text-xs tabular-nums ${
                    active ? "bg-primary-100 text-primary-800" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {counts.data[v]}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {view === "inbox" && (
        <div role="group" aria-label="Suggested next step" className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-slate-700">Suggested next step</span>
          {([undefined, ...OUTREACH_FILTERS] as const).map((action) => (
            <button
              key={action ?? "all"}
              type="button"
              aria-pressed={outreach === action}
              onClick={() => {
                setOutreach(action);
                setSelectedId(null);
              }}
              className={`rounded-full border px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 ${
                outreach === action ? "border-primary-700 bg-primary-50 font-semibold text-primary-800" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {action ? OUTREACH_FILTER_LABELS[action] : "All leads"}
            </button>
          ))}
        </div>
      )}

      <form
        role="search"
        onSubmit={(e) => e.preventDefault()}
        className={`grid gap-3 sm:items-end ${
          showCity ? "sm:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]" : "sm:grid-cols-[2fr_1fr_1fr_1fr_auto]"
        }`}
      >
        <div>
          <label htmlFor="q" className="mb-1 block text-xs font-medium text-slate-600">
            Search
          </label>
          <div className="relative">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="q"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Try "dallas hvac >1m", "tdlr frisco", or GC name'
              className={`${fieldClass} pl-9`}
            />
          </div>
          {(smart.city || smart.trade || smart.stage || smart.sizeBand) && (
            <p className="mt-1 inline-flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-primary-700">
              <Sparkles aria-hidden className="h-3 w-3" />
              Smart filter:
              {smart.city && <span className="rounded bg-primary-50 px-1.5 py-0.5">{smart.city}</span>}
              {smart.trade && <span className="rounded bg-primary-50 px-1.5 py-0.5">{TRADE_LABELS[smart.trade]}</span>}
              {smart.stage && <span className="rounded bg-primary-50 px-1.5 py-0.5">Early TDLR</span>}
              {smart.sizeBand && <span className="rounded bg-primary-50 px-1.5 py-0.5">{SIZE_BAND_LABELS[smart.sizeBand]}</span>}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="stage" className="mb-1 block text-xs font-medium text-slate-600">
            Bid timing
          </label>
          <select id="stage" value={stage} onChange={(e) => setStage(e.target.value as LeadStage | "")} className={fieldClass}>
            <option value="">All timings</option>
            {LEAD_STAGES.map((s) => (
              <option key={s} value={s}>
                {BID_TIMING_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="trade" className="mb-1 block text-xs font-medium text-slate-600">
            Trade
          </label>
          <select id="trade" value={trade} onChange={(e) => setTrade(e.target.value as Trade | "")} className={fieldClass}>
            <option value="">All trades</option>
            {TRADES.filter((t) => account.data.trades.includes(t)).map((t) => (
              <option key={t} value={t}>
                {TRADE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
        {showCity && (
          <div>
            <label htmlFor="city" className="mb-1 block text-xs font-medium text-slate-600">
              City
            </label>
            <select id="city" value={city} onChange={(e) => setCity(e.target.value)} className={fieldClass}>
              <option value="">All cities</option>
              {cityOptions.map((c) => (
                <option key={c.jurisdiction} value={c.jurisdiction}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label htmlFor="size" className="mb-1 block text-xs font-medium text-slate-600">
            Job size
          </label>
          <select
            id="size"
            value={sizeBand}
            onChange={(e) => setSizeBand(e.target.value as SizeBand | "")}
            aria-describedby="size-help"
            className={fieldClass}
          >
            <option value="">Any size</option>
            {SIZE_BANDS.map((b) => (
              <option key={b} value={b}>
                {SIZE_BAND_LABELS[b]}
              </option>
            ))}
          </select>
          <span id="size-help" className="sr-only">
            Uses the stated project value, or $100 per square foot when only the building size is listed. Jobs with neither are shown only for Any size.
          </span>
        </div>
        <div className="flex rounded-lg border border-slate-300 bg-white p-0.5" role="group" aria-label="Display">
          {(["list", "map"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 ${
                mode === m ? "bg-slate-900 text-white" : "text-slate-700 hover:bg-slate-100"
              }`}
            >
              {m === "list" ? <List aria-hidden className="h-4 w-4" /> : <MapIcon aria-hidden className="h-4 w-4" />}
              {m === "list" ? "List" : "Map"}
            </button>
          ))}
        </div>
      </form>

      {pages.error ? (
        <ErrorState error={pages.error} onRetry={() => pages.refetch()} />
      ) : pages.isLoading ? (
        <ListSkeleton />
      ) : leads.length === 0 ? (
        <EmptyState {...EMPTY_COPY[view]} />
      ) : (
        <>
          <p className="text-sm text-slate-600" aria-live="polite">
            {mode === "map"
              ? `${leads.length - unmapped} of ${leads.length} loaded jobs on the map${unmapped ? ` (${unmapped} address${unmapped === 1 ? "" : "es"} could not be placed)` : ""}`
              : `Showing ${leads.length} of ${total} job${total === 1 ? "" : "s"}, highest lead scores first`}
            {sizeBand && " · Job size uses the stated value, or $100 per sq ft when only the building size is listed."}
          </p>

          {mode === "map" && (
            <div className="space-y-4">
              <LeadMap leads={leads} selectedId={selectedId} onSelect={setSelectedId} />
              {selected ? (
                <LeadCard
                  lead={selected}
                  company={account.data}
                  busy={setStatus.isPending}
                  onStatus={(s) => change(selected.project_id, selected.title, selected.status, s)}
                />
              ) : (
                <p className="text-sm text-slate-500">Select a pin to see the job.</p>
              )}
            </div>
          )}

          {mode === "list" && (
            <div className="space-y-4">
              {leads.map((lead) => (
                <LeadCard
                  key={lead.project_id}
                  lead={lead}
                  company={account.data}
                  busy={setStatus.isPending}
                  onStatus={(s) => change(lead.project_id, lead.title, lead.status, s)}
                  showAiInsight={account.data?.has_access === true}
                />
              ))}
              {isGated && (
                <div className="rounded-2xl border-2 border-dashed border-primary-200 bg-primary-50/60 px-6 py-8 text-center">
                  <Lock aria-hidden className="mx-auto mb-3 h-8 w-8 text-primary-400" />
                  <p className="text-base font-semibold text-slate-900">
                    {gatedTotal > leads.length
                      ? `${leads.length} of ${gatedTotal.toLocaleString()} leads shown`
                      : "Upgrade to unlock full GC contacts & daily calls"}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    GC phones, bid-desk emails, and subcontractor portals unlock on a paid plan. Use the bar above to subscribe.
                  </p>
                  <Link
                    href="/#pricing"
                    className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-primary-700 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-800"
                  >
                    <CreditCard aria-hidden className="h-4 w-4" />
                    View pricing &amp; subscribe
                  </Link>
                </div>
              )}
            </div>
          )}

          {pages.hasNextPage && (
            <button
              type="button"
              onClick={() => pages.fetchNextPage()}
              disabled={pages.isFetchingNextPage}
              className="w-full rounded-lg border border-slate-300 bg-white py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              {pages.isFetchingNextPage ? "Loading…" : mode === "map" ? "Load more jobs onto the map" : "Load more"}
            </button>
          )}
        </>
      )}

      {setStatus.error && (
        <p role="alert" className="text-sm text-red-700">
          {setStatus.error instanceof Error ? setStatus.error.message : "Could not update that job."}
        </p>
      )}

      {toast && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg"
        >
          <span className="truncate">
            {toast.next === "NEW" ? "Moved back to Inbox" : `Marked ${STATUS_LABELS[toast.next]}`}: {toast.title}
          </span>
          <button
            type="button"
            onClick={() => {
              setStatus.mutate({ projectId: toast.projectId, status: toast.previous });
              setToast(null);
            }}
            className="inline-flex shrink-0 items-center gap-1 font-semibold text-primary-200 hover:text-white"
          >
            <Undo2 aria-hidden className="h-4 w-4" /> Undo
          </button>
        </div>
      )}
    </div>
  );
}

export function AccountStrip({ account }: { account: Account }) {
  return (
    <div className="space-y-3">
      <SubscriptionBar account={account} />
      {account.license ? (
        <LicenseBadge license={account.license} />
      ) : (
        <p className="text-sm text-slate-600">
          <Link href="/onboarding" className="font-medium text-primary-700 underline">Verify your TDLR license</Link> to add a
          Verified badge to your account.
        </p>
      )}
    </div>
  );
}

export function PreferencesBar({ account, defaultOpen = false }: { account: Account; defaultOpen?: boolean }) {
  const { trades, tenant_name: tenantName, coverage, cities } = account;
  const saveTrades = useUpdateTrades();
  const saveCities = useSetServiceArea();
  const saveProfile = useSetOutreachProfile();
  const [draft, setDraft] = useState<Trade[] | null>(defaultOpen ? trades : null);
  const [cityDraft, setCityDraft] = useState<string[] | null | undefined>(defaultOpen ? cities : undefined);
  const [profileDraft, setProfileDraft] = useState<string | undefined>(defaultOpen ? (account.outreach_profile ?? "") : undefined);
  const [savedMsg, setSavedMsg] = useState(false);
  const editing = defaultOpen || draft !== null || cityDraft !== undefined || profileDraft !== undefined || trades.length === 0;
  const picked = draft ?? trades;
  const pickedCities = cityDraft === undefined ? cities : cityDraft;
  const pickedProfile = profileDraft ?? account.outreach_profile ?? "";
  const busy = saveTrades.isPending || saveCities.isPending || saveProfile.isPending;
  const error = saveTrades.error ?? saveCities.error ?? saveProfile.error;

  const close = () => {
    setDraft(null);
    setCityDraft(undefined);
    setProfileDraft(undefined);
  };
  const save = async () => {
    const sameCities = JSON.stringify([...(pickedCities ?? [])].sort()) === JSON.stringify([...(cities ?? [])].sort());
    try {
      if (picked.join() !== trades.join()) await saveTrades.mutateAsync(picked);
      if (!sameCities) await saveCities.mutateAsync(pickedCities);
      if (pickedProfile.trim() !== (account.outreach_profile ?? "")) await saveProfile.mutateAsync(pickedProfile.trim());
      if (defaultOpen) {
        setSavedMsg(true);
        setTimeout(() => setSavedMsg(false), 3000);
      } else {
        close();
      }
    } catch {
      // Shown below via the mutation's error state.
    }
  };

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <span className="text-sm text-slate-600">{tenantName} · leads for</span>
        <ul className="flex flex-wrap gap-1.5">
          {trades.map((t) => (
            <li key={t} className="rounded-full bg-primary-100 px-2.5 py-0.5 text-xs font-medium text-primary-800">
              {TRADE_LABELS[t]}
            </li>
          ))}
        </ul>
        {coverage.length > 1 && (
          <span className="text-sm text-slate-600">in {cityListLabel(coverage, cities)}</span>
        )}
        <button
          type="button"
          onClick={() => setDraft(trades)}
          className="ml-auto rounded text-sm font-medium text-primary-700 hover:text-primary-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
        >
          Edit
        </button>
      </div>
    );
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <TradePicker selected={picked} onChange={setDraft} disabled={busy} />
      {coverage.length > 1 && (
        <CityPicker coverage={coverage} selected={pickedCities} onChange={setCityDraft} disabled={busy} />
      )}
      <label className="block text-sm">
        <span className="font-medium text-slate-900">How you introduce your company</span>
        <span className="block text-xs text-slate-600">
          Used word for word in every call opener, e.g. &ldquo;We&rsquo;re a licensed commercial mechanical contractor and
          have crew availability this month.&rdquo; Only include what&rsquo;s true for your company.
        </span>
        <textarea
          value={pickedProfile}
          onChange={(e) => setProfileDraft(e.target.value)}
          maxLength={OUTREACH_PROFILE_MAX}
          rows={2}
          disabled={busy}
          className={`${fieldClass} mt-1`}
        />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-500">Saved to your company account; your daily digest uses the same settings.</p>
        <div className="flex gap-2">
          {trades.length > 0 && (
            <button
              type="button"
              onClick={close}
              className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
          )}
          {savedMsg && <span className="text-xs font-semibold text-emerald-700">Saved!</span>}
          <button
            type="button"
            onClick={save}
            disabled={picked.length === 0 || busy}
            className="rounded-lg bg-primary-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-60"
          >
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error instanceof Error ? error.message : "Could not save your settings."}
        </p>
      )}
    </section>
  );
}
