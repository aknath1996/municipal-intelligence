"use client";

import { useEffect, useState } from "react";
import { KeyRound, RefreshCw, Shield, Users } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";

interface TenantRow {
  tenant_id: string;
  company_name: string;
  plan_status: string;
  trial_ends_at: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  created_at: string;
}

interface SupportSnapshot {
  grant: { grant_id: string; user_email: string; tenant_id: string | null; expires_at: string };
  tenant: {
    tenant_id: string;
    company_name: string;
    plan_status: string;
    trial_ends_at: string | null;
    stripe_customer_id: string | null;
    trades: string[];
    cities: string[];
    saved_count: number;
    contacted_count: number;
    bidding_count: number;
  } | null;
}

export default function MinLaneAdminPage() {
  const [tab, setTab] = useState<"subs" | "support">("subs");
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [token, setToken] = useState("");
  const [snapshot, setSnapshot] = useState<SupportSnapshot | null>(null);
  const [supportErr, setSupportErr] = useState<string | null>(null);
  const [supportBusy, setSupportBusy] = useState(false);

  async function loadTenants() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/subscribers");
      if (res.status === 403) {
        setError("Access denied — sign in as admin@minlane.com to view this page.");
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load accounts");
      setTenants(data.tenants ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTenants();
  }, []);

  async function runAction(tenant_id: string, action: "activate" | "extend_trial" | "downgrade") {
    setBusyId(tenant_id);
    try {
      const res = await fetch("/api/admin/subscribers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenant_id, action }),
      });
      if (!res.ok) throw new Error("Action failed");
      await loadTenants();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Action failed");
    } finally {
      setBusyId(null);
    }
  }

  async function lookupSupportKey(e: React.FormEvent) {
    e.preventDefault();
    setSupportBusy(true);
    setSupportErr(null);
    setSnapshot(null);
    try {
      const res = await fetch("/api/admin/support-view", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Lookup failed");
      setSnapshot(data);
    } catch (err) {
      setSupportErr(err instanceof Error ? err.message : "Lookup failed");
    } finally {
      setSupportBusy(false);
    }
  }

  const filtered = tenants.filter(
    (t) => !query.trim() || t.company_name.toLowerCase().includes(query.trim().toLowerCase()) || t.tenant_id.includes(query.trim())
  );

  return (
    <AppShell title="Owner Admin" subtitle="Manage company subscriptions and inspect read-only customer support keys.">
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-primary-700">
            <Shield aria-hidden className="h-3.5 w-3.5" /> Locked to admin@minlane.com
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTab("subs")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
                tab === "subs" ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-700"
              }`}
            >
              <Users aria-hidden className="h-3.5 w-3.5" /> Accounts ({tenants.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("support")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
                tab === "support" ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-700"
              }`}
            >
              <KeyRound aria-hidden className="h-3.5 w-3.5" /> Support Key Viewer
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>
        )}

        {tab === "subs" && !error && (
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search company name..."
                className="w-full max-w-sm rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                onClick={loadTenants}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw aria-hidden className="h-3.5 w-3.5" /> Refresh
              </button>
            </div>

            {loading ? (
              <p className="py-6 text-center text-sm text-slate-500">Loading accounts...</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-[11px] uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-4">Company</th>
                      <th className="py-2 pr-4">Plan</th>
                      <th className="py-2 pr-4">Trial Ends</th>
                      <th className="py-2 pr-4">Stripe</th>
                      <th className="py-2">Quick Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filtered.map((t) => (
                      <tr key={t.tenant_id} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-4 font-semibold text-slate-900">{t.company_name}</td>
                        <td className="py-2.5 pr-4">
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-800">{t.plan_status}</span>
                        </td>
                        <td className="py-2.5 pr-4 text-slate-600">
                          {t.trial_ends_at ? new Date(t.trial_ends_at).toLocaleDateString() : "—"}
                        </td>
                        <td className="py-2.5 pr-4">
                          {t.stripe_customer_id ? (
                            <a
                              href={`https://dashboard.stripe.com/customers/${t.stripe_customer_id}`}
                              target="_blank"
                              rel="noreferrer"
                              className="font-mono text-primary-700 hover:underline"
                            >
                              {t.stripe_customer_id.slice(0, 14)}…
                            </a>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              disabled={busyId === t.tenant_id}
                              onClick={() => runAction(t.tenant_id, "extend_trial")}
                              className="rounded border border-sky-200 bg-sky-50 px-2 py-0.5 font-semibold text-sky-900 hover:bg-sky-100 disabled:opacity-50"
                            >
                              +7d Trial
                            </button>
                            <button
                              type="button"
                              disabled={busyId === t.tenant_id}
                              onClick={() => runAction(t.tenant_id, "activate")}
                              className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50"
                            >
                              Activate
                            </button>
                            <button
                              type="button"
                              disabled={busyId === t.tenant_id}
                              onClick={() => runAction(t.tenant_id, "downgrade")}
                              className="rounded border border-slate-200 bg-white px-2 py-0.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                            >
                              Free Radar
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === "support" && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm text-slate-600">
              Ask the customer to open <strong>Settings → Temporary Support Access Key</strong> and read you their 24-hour code (e.g. <code className="font-mono">ML-XXXX-XXXX</code>).
            </p>
            <form onSubmit={lookupSupportKey} className="flex flex-wrap gap-2">
              <input
                type="text"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="ML-XXXX-XXXX"
                className="w-60 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm uppercase"
                required
              />
              <button
                type="submit"
                disabled={supportBusy}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {supportBusy ? "Checking..." : "Inspect Read-Only Snapshot"}
              </button>
            </form>
            {supportErr && <p className="text-sm text-rose-700">{supportErr}</p>}

            {snapshot && (
              <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/40 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-slate-900">
                    Read-Only Support Session: {snapshot.grant.user_email}
                  </p>
                  <span className="text-slate-600">
                    Expires: {new Date(snapshot.grant.expires_at).toLocaleString()}
                  </span>
                </div>
                {snapshot.tenant ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1">
                      <p className="font-bold text-slate-800">{snapshot.tenant.company_name}</p>
                      <p className="text-slate-600">Plan: <strong>{snapshot.tenant.plan_status}</strong></p>
                      <p className="text-slate-600">Trades: {snapshot.tenant.trades.join(", ") || "None"}</p>
                      <p className="text-slate-600">Cities: {snapshot.tenant.cities.join(", ") || "All covered Texas cities"}</p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-1">
                      <p className="font-bold text-slate-800">Pipeline Counts</p>
                      <p className="text-slate-600">Saved: <strong>{snapshot.tenant.saved_count}</strong></p>
                      <p className="text-slate-600">Contacted: <strong>{snapshot.tenant.contacted_count}</strong></p>
                      <p className="text-slate-600">Bidding: <strong>{snapshot.tenant.bidding_count}</strong></p>
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-600">User has not completed company onboarding yet.</p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
