"use client";

import { useState } from "react";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import { Trade, TRADE_LABELS, TRADES } from "@/lib/validators";

const TEXAS_CITIES = [
  "Dallas, TX",
  "Fort Worth, TX",
  "Austin, TX",
  "Houston, TX",
  "San Antonio, TX",
  "Plano, TX",
  "Frisco, TX",
  "Arlington, TX",
  "Irving, TX",
  "McKinney, TX",
  "Allen, TX",
  "Richardson, TX",
  "El Paso, TX",
  "Other Texas City",
];

const BID_DEADLINES = [
  "Urgent (< 1 week)",
  "1–2 weeks",
  "2–4 weeks",
  "1–3 months / Budget Pricing",
];

export function RfqForm() {
  const [projectName, setProjectName] = useState("");
  const [city, setCity] = useState("Dallas, TX");
  const [trade, setTrade] = useState<Trade>("COMMERCIAL_HVAC");
  const [projectSize, setProjectSize] = useState("");
  const [bidDeadline, setBidDeadline] = useState(BID_DEADLINES[1]);
  const [scopeNotes, setScopeNotes] = useState("");
  const [gcName, setGcName] = useState("");
  const [gcCompany, setGcCompany] = useState("");
  const [gcEmail, setGcEmail] = useState("");
  const [gcPhone, setGcPhone] = useState("");
  const [website, setWebsite] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/rfq", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project_name: projectName,
          city,
          trade,
          project_size: projectSize,
          bid_deadline: bidDeadline,
          scope_notes: scopeNotes,
          gc_name: gcName,
          gc_company: gcCompany,
          gc_email: gcEmail,
          gc_phone: gcPhone,
          website,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Please check your entries and try again.");
      } else {
        setSubmittedId(data.rfq_id);
      }
    } catch {
      setError("Network error submitting request. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (submittedId) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-6 sm:p-8">
        <div className="flex items-start gap-3">
          <CheckCircle2 aria-hidden className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
          <div className="space-y-2">
            <h2 className="text-xl font-bold text-slate-950">MEP Bid Request Registered</h2>
            <p className="text-sm text-slate-700">
              Your Request ID is{" "}
              <code className="rounded bg-white px-2 py-0.5 font-mono text-xs font-bold text-emerald-900 ring-1 ring-emerald-200">
                {submittedId}
              </code>
              . We are routing your request ({TRADE_LABELS[trade]} · {city}) privately to 1–3 vetted licensed Texas
              commercial contractors in your area — never blasted to a crowded bid board.
            </p>
            <p className="text-xs text-slate-600">
              Matched contractors will contact you directly to review plans and submit formal proposals.
            </p>
            <button
              type="button"
              onClick={() => {
                setSubmittedId(null);
                setProjectName("");
                setProjectSize("");
                setScopeNotes("");
              }}
              className="mt-2 rounded-lg border border-emerald-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
            >
              Submit another bid request
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <input
        aria-hidden
        tabIndex={-1}
        className="sr-only"
        name="website"
        value={website}
        onChange={(e) => setWebsite(e.target.value)}
        autoComplete="off"
      />

      <div className="space-y-4">
        <h2 className="text-base font-bold text-slate-950">1. Commercial Project &amp; Trade Needed</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Project Name or Street Address *
            </label>
            <input
              required
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder="e.g. Retail Finish-Out — 4500 Belt Line Rd, Suite 200"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Texas City *
            </label>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {TEXAS_CITIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Commercial Trade Needed *
            </label>
            <select
              value={trade}
              onChange={(e) => setTrade(e.target.value as Trade)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {TRADES.map((t) => (
                <option key={t} value={t}>
                  Commercial {TRADE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Approx. Sq Ft or Project Budget
            </label>
            <input
              value={projectSize}
              onChange={(e) => setProjectSize(e.target.value)}
              placeholder="e.g. 18,000 sq ft / $1.8M TI"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Target Bid Deadline *
            </label>
            <select
              value={bidDeadline}
              onChange={(e) => setBidDeadline(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {BID_DEADLINES.map((w) => (
                <option key={w} value={w}>
                  {w}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Scope Summary &amp; Plan Link (Optional)
            </label>
            <textarea
              rows={3}
              value={scopeNotes}
              onChange={(e) => setScopeNotes(e.target.value)}
              placeholder="e.g. 3 RTUs + ductwork for medical office TI; 400A service upgrade; grease trap & 6 fixtures. Drop plan-room link if ready."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
        </div>
      </div>

      <div className="space-y-4 border-t border-slate-100 pt-5">
        <h2 className="text-base font-bold text-slate-950">2. Where Should Contractors Send Proposals?</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">Your Name *</label>
            <input
              required
              value={gcName}
              onChange={(e) => setGcName(e.target.value)}
              placeholder="e.g. Sarah Martinez"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">
              Company (GC / Developer / Property Mgr) *
            </label>
            <input
              required
              value={gcCompany}
              onChange={(e) => setGcCompany(e.target.value)}
              placeholder="e.g. Lone Star Commercial Builders"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">Work Email *</label>
            <input
              type="email"
              required
              value={gcEmail}
              onChange={(e) => setGcEmail(e.target.value)}
              placeholder="estimating@yourgc.com"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-700">Phone</label>
            <input
              type="tel"
              value={gcPhone}
              onChange={(e) => setGcPhone(e.target.value)}
              placeholder="(214) 555-0148"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
            />
          </div>
        </div>
      </div>

      {error && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{error}</p>}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          <ShieldCheck aria-hidden className="h-4 w-4 text-emerald-600" />
          Free for Texas GCs &amp; developers · Privately routed to max 1–3 vetted subs
        </p>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-primary-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-primary-800 disabled:opacity-60"
        >
          {busy ? "Submitting…" : "Request Commercial MEP Bids →"}
        </button>
      </div>
    </form>
  );
}
