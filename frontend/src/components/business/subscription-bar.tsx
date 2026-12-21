"use client";

import { useState } from "react";
import { CreditCard, ShieldCheck, Sparkles } from "lucide-react";
import { PRICE_6MO_MONTHS, PRICE_6MO_SAVINGS_USD, PRICE_6MO_USD, PRICE_MONTHLY_USD, TRIAL_DAYS } from "@/lib/legal";
import { Account } from "@/lib/validators";

export function SubscriptionBar({ account }: { account: Account }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const daysLeft =
    account.plan_status === "TRIALING" && account.trial_ends_at
      ? Math.max(0, Math.ceil((new Date(account.trial_ends_at).getTime() - Date.now()) / 86_400_000))
      : null;

  async function launchBilling(endpoint: "/api/billing/checkout" | "/api/billing/portal", plan?: "monthly" | "6mo") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: plan ? JSON.stringify({ plan }) : undefined,
      });
      const data = (await res.json()) as {
        configured?: boolean;
        url?: string;
        fallbackMailto?: string;
        error?: string;
        message?: string;
      };
      if (data.url) {
        window.location.href = data.url;
        return;
      }
      if (data.fallbackMailto) {
        window.location.href = data.fallbackMailto;
        return;
      }
      setError(data.error ?? data.message ?? "Could not open billing.");
    } catch {
      setError("Network error opening billing.");
    } finally {
      setBusy(false);
    }
  }

  if (account.plan_status === "ACTIVE") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-sm text-emerald-950">
        <span className="inline-flex items-center gap-2 font-medium">
          <ShieldCheck aria-hidden className="h-4 w-4 text-emerald-700" />
          MinLane Active Plan · ${PRICE_MONTHLY_USD}/mo (Full Texas access &amp; worked-pipeline CSV export)
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={() => launchBilling("/api/billing/portal")}
          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-60"
        >
          <CreditCard aria-hidden className="h-3.5 w-3.5" />
          {busy ? "Opening…" : "Manage billing"}
        </button>
        {error && <p className="w-full text-xs text-red-700">{error}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary-200 bg-primary-50/80 px-4 py-3 text-sm text-primary-950">
      <div className="space-y-0.5">
        <p className="inline-flex items-center gap-1.5 font-semibold">
          <Sparkles aria-hidden className="h-4 w-4 text-primary-700" />
          {daysLeft !== null
            ? `Free ${TRIAL_DAYS}-day trial · ${daysLeft} day${daysLeft === 1 ? "" : "s"} left`
            : account.plan_status === "PAST_DUE"
              ? "Subscription past due — update payment method"
              : "Free Monday Radar — upgrade for daily 7 AM calls & full GC contacts"}
        </p>
        <p className="text-xs text-primary-800">
          ${PRICE_MONTHLY_USD}/mo flat for your whole team · All 3 MEP trades · 13 Texas cities · Cancel anytime.
        </p>
      </div>
      <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
        <button
          type="button"
          disabled={busy}
          onClick={() => launchBilling("/api/billing/checkout", "monthly")}
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-primary-800 disabled:opacity-60"
        >
          <CreditCard aria-hidden className="h-3.5 w-3.5" />
          {busy ? "Redirecting…" : `$${PRICE_MONTHLY_USD}/mo`}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => launchBilling("/api/billing/checkout", "6mo")}
          className="inline-flex items-center gap-1.5 rounded-lg border border-primary-300 bg-white px-3.5 py-2 text-xs font-semibold text-primary-800 hover:bg-primary-50 disabled:opacity-60"
        >
          ${PRICE_6MO_USD} / {PRICE_6MO_MONTHS} mo
          <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
            save ${PRICE_6MO_SAVINGS_USD}
          </span>
        </button>
      </div>
      {error && <p className="w-full text-xs text-red-700">{error}</p>}
    </div>
  );
}
