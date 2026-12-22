"use client";

import Link from "next/link";
import { AppShell } from "@/components/layout/app-shell";
import { AccountStrip, PreferencesBar } from "@/components/business/leads-workspace";
import { SupportKeyCard } from "@/components/business/support-key-card";
import { ErrorState, ListSkeleton } from "@/components/business/states";
import { useAccount } from "@/lib/hooks";

export default function SettingsPage() {
  const account = useAccount();
  return (
    <AppShell title="Settings" subtitle="Your trades, cities and how you introduce your company. Shared by your whole team.">
      {account.error ? (
        <ErrorState error={account.error} onRetry={() => account.refetch()} />
      ) : !account.data ? (
        <ListSkeleton />
      ) : (
        <div className="space-y-5">
          <AccountStrip account={account.data} />
          <PreferencesBar account={account.data} defaultOpen />
          <SupportKeyCard />
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
            <Link href="/digest" className="font-medium text-primary-700 underline">Preview Daily Digest email</Link>
            <Link href="/onboarding" className="font-medium text-primary-700 underline">Verify your TDLR license</Link>
            <Link href="/data-limitations" className="font-medium text-primary-700 underline">What our data can and can&apos;t tell you</Link>
          </p>
        </div>
      )}
    </AppShell>
  );
}
