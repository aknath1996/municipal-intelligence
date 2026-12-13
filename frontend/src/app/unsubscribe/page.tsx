"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, MailX } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";

function UnsubscribeForm() {
  const params = useSearchParams();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [status, setStatus] = useState<"idle" | "submitting" | "done" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed) return;
    setStatus("submitting");
    setMessage(null);
    try {
      const res = await fetch("/api/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus("error");
        setMessage(data.message ?? data.error ?? "Could not process your request. Please check the email address.");
        return;
      }
      setStatus("done");
      setMessage(`${data.email ?? trimmed} has been unsubscribed from MinLane emails.`);
    } catch {
      setStatus("error");
      setMessage("Network error — please try again.");
    }
  }

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <div className="flex items-center gap-2 text-slate-900">
        <MailX aria-hidden className="h-5 w-5 text-slate-600" />
        <h1 className="text-xl font-bold">Unsubscribe from MinLane emails</h1>
      </div>
      <p className="mt-2 text-sm text-slate-600">
        Confirm your email address below to opt out of the 7:00 AM Daily Digest and Free Monday Radar emails.
      </p>

      {status === "done" ? (
        <div className="mt-5 space-y-4">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-950">
            <p className="flex items-center gap-2 font-medium">
              <CheckCircle2 aria-hidden className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>{message}</span>
            </p>
          </div>
          <Link href="/" className="inline-block text-sm font-medium text-primary-700 underline underline-offset-2">
            Return to MinLane
          </Link>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="mt-5 space-y-3">
          <label htmlFor="unsubscribe-email" className="block text-sm font-medium text-slate-700">
            Email address
          </label>
          <input
            id="unsubscribe-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@yourcompany.com"
            className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
          />
          <button
            type="submit"
            disabled={status === "submitting"}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {status === "submitting" ? "Unsubscribing…" : "Confirm unsubscribe"}
          </button>
          {status === "error" && message && (
            <p role="alert" className="text-xs text-red-700">
              {message}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <AppShell showBanner={false}>
      <div className="py-12">
        <Suspense fallback={<div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-500">Loading…</div>}>
          <UnsubscribeForm />
        </Suspense>
      </div>
    </AppShell>
  );
}
