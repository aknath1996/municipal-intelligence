"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { List, Map as MapIcon, Search, Undo2 } from "lucide-react";
import { useAccount, useLeadCounts, useLeadPages, useSetOutreachProfile, useSetServiceArea, useSetStatus, useUpdateTrades } from "@/lib/hooks";
import {
  Account,
  LEAD_STAGES,
  LEAD_VIEWS,
  LeadFilters,
  LeadStage,
  LeadStatus,
  LeadView,
  OUTREACH_FILTER_LABELS,
  OUTREACH_FILTERS,
  OUTREACH_PROFILE_MAX,
  SIZE_BAND_LABELS,
  SIZE_BANDS,
  SizeBand,
  STAGE_LABELS,
  STATUS_LABELS,
  TRADE_LABELS,
  TRADES,
  Trade,
  VIEW_LABELS,
} from "@/lib/validators";
import { CityPicker, cityListLabel } from "./city-picker";
import { LeadCard } from "./lead-card";
import { LeadMap } from "./lead-map";
import { LicenseBadge } from "./onboarding";
import { TradePicker } from "./trade-picker";
import { EmptyState, ErrorState, ListSkeleton } from "./states";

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
  const [shortlist, setShortlist] = useState(false);
  const [minAreaSqft, setMinAreaSqft] = useState<number>();
  const [mode, setMode] = useState<"list" | "map">("list");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [stage, setStage] = useState<LeadStage | "">("");
  const [outreach, setOutreach] = useState<LeadFilters["outreach"]>();
  const [trade, setTrade] = useState<Trade | "">("");
  const [city, setCity] = useState("");
  const [sizeBand, setSizeBand] = useState<SizeBand | "">("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const showShortlist = view === "inbox" && shortlist;
  const pages = useLeadPages(
    {
      view,
      outreach: view === "inbox" ? outreach : undefined,
      preset: showShortlist ? "next5" : undefined,
      minAreaSqft: showShortlist ? minAreaSqft : undefined,
      q: debounced || undefined,
      stage: stage || undefined,
      trade: trade || undefined,
      city: city || undefined,
      sizeBand: sizeBand || undefined,
    },
    ready
  );
  const leads = useMemo(() => pages.data?.pages.flatMap((p) => p.projects) ?? [], [pages.data]);
  const total = pages.data?.pages[0]?.total ?? 0;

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

  return (
    <div className="space-y-5">
      <AccountStrip account={account.data} />
      <PreferencesBar account={account.data} />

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

      {view === "inbox" && (
        <section aria-label="Inbox shortlist" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary-200 bg-primary-50 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">My Next 5 <span className="font-normal text-slate-600">· Pilot</span></h2>
            <p className="text-sm text-slate-700">Up to five strong matches in Dallas and Fort Worth, based on the record date, not the import date.</p>
          </div>
          <button
            type="button"
            aria-pressed={showShortlist}
            onClick={() => {
              setShortlist(!shortlist);
              setSelectedId(null);
            }}
            className="rounded-lg border border-primary-600 px-3 py-1.5 text-sm font-medium text-primary-800 hover:bg-primary-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
          >
            My Next 5 only
          </button>
          {showShortlist && (
            <label className="block basis-full text-xs font-medium text-slate-700">
              Minimum building size
              <select
                value={minAreaSqft ?? ""}
                onChange={(e) => {
                  setMinAreaSqft(e.target.value ? Number(e.target.value) : undefined);
                  setSelectedId(null);
                }}
                className={`${fieldClass} mt-1 max-w-56`}
              >
                <option value="">Any size (including unknown)</option>
                <option value={2500}>2,500 sq ft</option>
                <option value={10000}>10,000 sq ft</option>
                <option value={25000}>25,000 sq ft</option>
                <option value={50000}>50,000 sq ft</option>
              </select>
            </label>
          )}
        </section>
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
              placeholder="Address, project name or permit #"
              className={`${fieldClass} pl-9`}
            />
          </div>
        </div>
        <div>
          <label htmlFor="stage" className="mb-1 block text-xs font-medium text-slate-600">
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
          <label htmlFor="trade" className="mb-1 block text-xs font-medium text-slate-600">
            Trade
          </label>
          <select id="trade" value={trade} onChange={(e) => setTrade(e.target.value as Trade | "")} className={fieldClass}>
            <option value="">All my trades</option>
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
              <option value="">All my cities</option>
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
        showShortlist
          ? <EmptyState title="No shortlist matches" body="No unworked leads match your filters and the seven-day record window. Turn off My Next 5 to see the full inbox." />
          : <EmptyState {...EMPTY_COPY[view]} />
      ) : (
        <>
          <p className="text-sm text-slate-600" aria-live="polite">
            {mode === "map"
              ? `${leads.length - unmapped} of ${leads.length} loaded jobs on the map${unmapped ? ` (${unmapped} address${unmapped === 1 ? "" : "es"} could not be placed)` : ""}`
              : showShortlist
                ? `${leads.length} of up to 5 matches, newest public records first`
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
                />
              ))}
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

function AccountStrip({ account }: { account: Account }) {
  const daysLeft =
    account.plan_status === "TRIALING" && account.trial_ends_at
      ? Math.max(0, Math.ceil((new Date(account.trial_ends_at).getTime() - Date.now()) / 86_400_000))
      : null;
  if (daysLeft === null && account.license) return <LicenseBadge license={account.license} />;
  if (daysLeft === null && !account.license) {
    return (
      <p className="text-sm text-slate-600">
        <Link href="/onboarding" className="font-medium text-primary-700 underline">Verify your TDLR license</Link> to add a
        Verified badge to your account.
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary-200 bg-primary-50 px-4 py-3 text-sm text-primary-900">
      <span>
        <span className="font-semibold">Free trial</span> · {daysLeft} day{daysLeft === 1 ? "" : "s"} left
      </span>
      {account.license ? (
        <LicenseBadge license={account.license} />
      ) : (
        <Link href="/onboarding" className="font-medium underline">Verify your TDLR license</Link>
      )}
    </div>
  );
}

function PreferencesBar({ account }: { account: Account }) {
  const { trades, tenant_name: tenantName, coverage, cities } = account;
  const saveTrades = useUpdateTrades();
  const saveCities = useSetServiceArea();
  const saveProfile = useSetOutreachProfile();
  const [draft, setDraft] = useState<Trade[] | null>(null);
  const [cityDraft, setCityDraft] = useState<string[] | null | undefined>(undefined);
  const [profileDraft, setProfileDraft] = useState<string | undefined>(undefined);
  const editing = draft !== null || cityDraft !== undefined || profileDraft !== undefined || trades.length === 0;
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
      close();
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
          Used word for word in every call opener, e.g. &ldquo;We&rsquo;re a licensed DFW mechanical contractor and have
          crew availability this month.&rdquo; Only include what&rsquo;s true for your company.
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
