import { SignUp } from "@clerk/nextjs";
import { AppShell } from "@/components/layout/app-shell";
import { isClerkConfigured } from "@/lib/auth";
import { TRIAL_DAYS } from "@/lib/legal";

export default function SignUpPage() {
  return (
    <AppShell
      title={`Start your free ${TRIAL_DAYS}-day trial`}
      subtitle="Step 1 of 2: create your login. Next, tell us about your company and the trades you bid on."
      showBanner={false}
    >
      {isClerkConfigured ? (
        <div className="flex flex-col items-center gap-4">
          {/* Terms/Privacy consent is a required checkbox inside Clerk's form (Clerk legal-consent setting). */}
          <SignUp />
          <p className="max-w-sm text-center text-xs text-slate-500">
            No card needed. MinLane is for business use by commercial contractors.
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