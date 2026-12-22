"use client";

import { useEffect, useState } from "react";
import { KeyRound, Trash2 } from "lucide-react";

interface Grant {
  grant_id: string;
  grant_token: string;
  expires_at: string;
}

export function SupportKeyCard() {
  const [grants, setGrants] = useState<Grant[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    try {
      const res = await fetch("/api/support-grant");
      if (!res.ok) return;
      const data = await res.json();
      setGrants(data.grants ?? []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function generate() {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/support-grant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ durationHours: 24 }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to generate key");
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    try {
      await fetch(`/api/support-grant?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      await load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="inline-flex items-center gap-1.5 text-base font-semibold text-slate-900">
            <KeyRound aria-hidden className="h-4 w-4 text-primary-600" /> Temporary Support Access Key (Read-Only)
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            On a call with MinLane support? Generate a 24-hour key so we can inspect your trades, cities, and billing status read-only. You can revoke it anytime.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={generate}
          className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {busy ? "Working..." : "Generate 24-Hour Support Key"}
        </button>
      </div>
      {err && <p className="mt-2 text-xs text-rose-700">{err}</p>}
      {grants.length > 0 && (
        <ul className="mt-4 space-y-2 border-t border-slate-100 pt-3">
          {grants.map((g) => (
            <li key={g.grant_id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-xs">
              <div>
                <span className="font-mono text-sm font-bold text-slate-900">{g.grant_token}</span>
                <span className="ml-2 text-slate-500">Expires {new Date(g.expires_at).toLocaleString()}</span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => revoke(g.grant_id)}
                className="inline-flex items-center gap-1 rounded px-2 py-1 font-medium text-rose-700 hover:bg-rose-50"
              >
                <Trash2 aria-hidden className="h-3.5 w-3.5" /> Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
