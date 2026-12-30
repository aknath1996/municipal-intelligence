import type { Metadata } from "next";
import { SignIn } from "@clerk/nextjs";
import { AppShell } from "@/components/layout/app-shell";
import { isClerkConfigured } from "@/lib/auth";

export const metadata: Metadata = {
  title: "Sign in | MinLane",
  robots: { index: false, follow: false },
};

export default function SignInPage() {
  return (
    <AppShell title="Sign in" showBanner={false}>
      {isClerkConfigured ? (
        <div className="flex justify-center">
          <SignIn />
        </div>
      ) : (
        <p className="rounded-lg border border-slate-200 bg-white p-5 text-slate-700">
          Accounts are not enabled in this environment yet. Add Clerk keys to <code>.env.local</code> to turn on
          sign-in. You can explore the demo without an account.
        </p>
      )}
    </AppShell>
  );
}
