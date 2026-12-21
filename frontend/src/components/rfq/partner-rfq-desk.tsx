"use client";

import { useEffect, useState } from "react";
import { Check, Copy, ExternalLink, Inbox, ShieldCheck } from "lucide-react";
import { Trade, TRADE_LABELS } from "@/lib/validators";

export interface InboundMepRfq {
  rfq_id: string;
  project_name: string;
  city: string;
  state: string;
  trade: Trade;
  project_size: string | null;
  bid_deadline: string;
  scope_notes: string | null;
  gc_name: string;
  gc_company: string;
  gc_email: string;
  gc_phone: string | null;
  status: "NEW" | "ROUTED" | "CLAIMED" | "QUOTED" | "WON" | "CLOSED";
  routed_partner_org: string | null;
  claimed_by_email: string | null;
  created_at: string;
}

export function PartnerRfqDesk({ onCountChange }: { onCountChange?: (n: number, isAdmin: boolean) => void }) {
  const [rfqs, setRfqs] = useState<InboundMepRfq[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [copiedLink, setCopiedLink] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [routeDrafts, setRouteDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    fetch("/api/rfq")
      .then((r) => (r.ok ? r.json() : { rfqs: [], isAdmin: false }))
      .then((d) => {
        if (!active) return;
        const rows = (d.rfqs ?? []) as InboundMepRfq[];
        const admin = Boolean(d.isAdmin);
        setRfqs(rows);
        setIsAdmin(admin);
        onCountChange?.(rows.length, admin);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [onCountChange]);

  async function updateStatus(
    rfqId: string,
    status: "ROUTED" | "CLAIMED" | "QUOTED" | "WON",
    routedPartnerOrg?: string
  ) {
    setBusyId(rfqId);
    try {
      const res = await fetch("/api/rfq", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rfq_id: rfqId,
          status,
          ...(routedPartnerOrg ? { routed_partner_org: routedPartnerOrg } : {}),
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setRfqs((prev) =>
          prev.map((r) =>
            r.rfq_id === rfqId
              ? {
                  ...r,
                  status: data.rfq?.status ?? status,
                  routed_partner_org: data.rfq?.routed_partner_org ?? r.routed_partner_org,
                  claimed_by_email: data.rfq?.claimed_by_email ?? r.claimed_by_email,
                }
              : r
          )
        );
      }
    } finally {
      setBusyId(null);
    }
  }

  const copyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/rfq`);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-900">Inbound GC Bid Requests (`/rfq`)</h2>
          <p className="text-xs text-slate-600">
            Exclusive MEP bid requests submitted by Texas GCs &amp; developers, routed privately to active paid
            MinLane subscribers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void copyShareLink()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            {copiedLink ? (
              <>
                <Check aria-hidden className="h-3.5 w-3.5 text-emerald-600" /> Copied /rfq Link
              </>
            ) : (
              <>
                <Copy aria-hidden className="h-3.5 w-3.5" /> Copy /rfq GC Link
              </>
            )}
          </button>
          <a
            href="/rfq"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
          >
            Open /rfq Form <ExternalLink aria-hidden className="h-3 w-3" />
          </a>
        </div>
      </div>

      {loading ? (
        <p className="mt-3 text-xs text-slate-500">Loading inbound GC bid requests…</p>
      ) : rfqs.length === 0 ? (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-dashed border-amber-300 bg-white px-4 py-4 text-xs text-slate-600">
          <Inbox aria-hidden className="h-4 w-4 text-amber-700" />
          <span>No routed GC bid requests yet. Share minlane.com/rfq with Texas GCs to capture direct MEP bids.</span>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {rfqs.map((r) => (
            <div key={r.rfq_id} className="rounded-lg border border-slate-200 bg-white p-3 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-800">
                      {r.rfq_id}
                    </code>
                    <span className="rounded-full bg-primary-100 px-2 py-0.5 font-bold text-primary-900">
                      {TRADE_LABELS[r.trade]}
                    </span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 font-bold text-amber-950">{r.status}</span>
                  </div>
                  <p className="mt-1.5 text-sm font-bold text-slate-900">
                    {r.project_name} — {r.city}
                  </p>
                  <p className="mt-0.5 text-slate-600">
                    {r.project_size ? `${r.project_size} · ` : ""}
                    Target bid: <strong>{r.bid_deadline}</strong> · GC: <strong>{r.gc_company}</strong> ({r.gc_name} ·{" "}
                    {r.gc_email}
                    {r.gc_phone ? ` · ${r.gc_phone}` : ""})
                  </p>
                  {r.scope_notes && <p className="mt-1 text-slate-700">Scope: {r.scope_notes}</p>}
                  {r.routed_partner_org && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-emerald-800">
                      <ShieldCheck aria-hidden className="h-3.5 w-3.5" />
                      Routed to subscriber: {r.routed_partner_org}
                      {r.claimed_by_email ? ` (claimed by ${r.claimed_by_email})` : ""}
                    </p>
                  )}
                  {isAdmin && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <input
                        type="text"
                        value={routeDrafts[r.rfq_id] ?? r.routed_partner_org ?? ""}
                        onChange={(e) => setRouteDrafts((prev) => ({ ...prev, [r.rfq_id]: e.target.value }))}
                        placeholder="Paid subscriber domain (e.g. acmehvac.com)"
                        className="w-64 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                      />
                      <button
                        type="button"
                        disabled={busyId === r.rfq_id || !(routeDrafts[r.rfq_id] ?? r.routed_partner_org ?? "").trim()}
                        onClick={() =>
                          void updateStatus(
                            r.rfq_id,
                            "ROUTED",
                            (routeDrafts[r.rfq_id] ?? r.routed_partner_org ?? "").trim()
                          )
                        }
                        className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        Route to Sub
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(r.status === "NEW" || r.status === "ROUTED") && (
                    <button
                      type="button"
                      disabled={busyId === r.rfq_id}
                      onClick={() => void updateStatus(r.rfq_id, "CLAIMED")}
                      className="rounded-md bg-amber-600 px-2.5 py-1 font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                    >
                      Claim Bid
                    </button>
                  )}
                  {(r.status === "NEW" || r.status === "ROUTED" || r.status === "CLAIMED") && (
                    <button
                      type="button"
                      disabled={busyId === r.rfq_id}
                      onClick={() => void updateStatus(r.rfq_id, "QUOTED")}
                      className="rounded-md bg-primary-700 px-2.5 py-1 font-semibold text-white hover:bg-primary-800 disabled:opacity-60"
                    >
                      Mark Quoted
                    </button>
                  )}
                  {r.status !== "WON" && (
                    <button
                      type="button"
                      disabled={busyId === r.rfq_id}
                      onClick={() => void updateStatus(r.rfq_id, "WON")}
                      className="rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-60"
                    >
                      Won Job
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
