import { SignUp } from "@clerk/nextjs";
import { AppShell } from "@/components/layout/app-shell";
import { isClerkConfigured } from "@/lib/auth";

export default function SignUpPage() {
  return (
    <AppShell title="Create your account" showBanner={false}>
      {isClerkConfigured ? (
        <div className="flex justify-center">
          <SignUp />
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
