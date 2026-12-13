"use client";

import Link from "next/link";
import { LogIn, RefreshCw, SearchX, UserX } from "lucide-react";
import { AppError } from "@/lib/api-client";
import { TRIAL_DAYS } from "@/lib/legal";
import { Button } from "../ui/button";

export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-4" role="status" aria-label="Loading leads">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="animate-pulse space-y-3 rounded-xl border border-slate-200 bg-white p-5">
          <div className="h-5 w-2/3 rounded bg-slate-200" />
          <div className="h-4 w-1/3 rounded bg-slate-100" />
          <div className="h-4 w-full rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
      <SearchX aria-hidden className="mx-auto mb-3 h-8 w-8 text-slate-400" />
      <p className="font-medium text-slate-900">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">{body}</p>
    </div>
  );
}

/** Maps API errors to something a contractor can act on. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const code = error instanceof AppError ? error.code : undefined;

  if (code === "UNAUTHENTICATED") {
    return (
      <Notice icon={<LogIn aria-hidden className="mx-auto mb-3 h-8 w-8 text-slate-400" />} title="Sign in to see your leads">
        <Link
          href="/sign-in"
          className="mt-4 inline-block rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"
        >
          Sign in
        </Link>
      </Notice>
    );
  }
  if (code === "NO_TENANT") {
    return (
      <Notice icon={<UserX aria-hidden className="mx-auto mb-3 h-8 w-8 text-slate-400" />} title={`Start your free ${TRIAL_DAYS}-day trial`}>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">
          Tell us about your company and the trades you bid on. Your leads appear right away.
        </p>
        <Link
          href="/onboarding"
          className="mt-4 inline-block rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700"
        >
          Set up your company
        </Link>
      </Notice>
    );
  }
  if (code === "TRIAL_ENDED" || code === "EMAIL_NOT_VERIFIED") {
    return (
      <Notice icon={<UserX aria-hidden className="mx-auto mb-3 h-8 w-8 text-slate-400" />} title={code === "TRIAL_ENDED" ? "Your free trial has ended" : "Verify your email"}>
        <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">{(error as AppError).message}</p>
      </Notice>
    );
  }

  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-6 py-8 text-center">
      <p className="font-medium text-red-900">We could not load your leads.</p>
      <p className="mt-1 text-sm text-red-800">Check your connection and try again.</p>
      <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
        <RefreshCw aria-hidden className="mr-2 h-4 w-4" /> Retry
      </Button>
    </div>
  );
}

function Notice({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <div role="status" className="rounded-xl border border-slate-200 bg-white px-6 py-10 text-center">
      {icon}
      <p className="font-medium text-slate-900">{title}</p>
      {children}
    </div>
  );
}
