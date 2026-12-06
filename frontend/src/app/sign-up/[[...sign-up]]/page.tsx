import Link from "next/link";
import { SignUp } from "@clerk/nextjs";
import { AppShell } from "@/components/layout/app-shell";
import { isClerkConfigured } from "@/lib/auth";

export default function SignUpPage() {
  return (
    <AppShell title="Create your account" showBanner={false}>
      {isClerkConfigured ? (
        <div className="flex flex-col items-center gap-4">
          <SignUp />
          <p className="max-w-sm text-center text-xs text-slate-500">
            By creating an account you agree to the{" "}
            <Link href="/terms" className="text-primary-700 underline">
              Terms of Service
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="text-primary-700 underline">
              Privacy Policy
            </Link>
            . MinLane is for business use by commercial contractors.
          </p>
        </div>
      ) : (
        <p className="rounded-lg border border-slate-200 bg-white p-5 text-slate-700">
          Accounts are not enabled in this environment yet. Add Clerk keys to <code>.env.local</code> to turn on
          sign-up.
        </p>
      )}
    </AppShell>
  );
}