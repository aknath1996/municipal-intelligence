"use client";

import Link from "next/link";
import { useAuth, UserButton } from "@clerk/nextjs";
import { isClerkConfigured } from "@/lib/auth";

const primary =
  "rounded-lg bg-primary-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2";
const quiet =
  "rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600";

/** Always-visible sign-in/trial links (server-rendered); swapped for the user menu once Clerk confirms a session. */
function SignedOutLinks() {
  return (
    <div className="flex items-center gap-1">
      <Link href="/sign-in" className={quiet}>
        Sign in
      </Link>
      <Link href="/sign-up" className={primary}>
        Start free trial
      </Link>
    </div>
  );
}

function ClerkAuthControls() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded || !isSignedIn) return <SignedOutLinks />;

  return (
    <UserButton
      showName
      appearance={{
        elements: {
          userButtonTrigger:
            "!rounded-full !border !border-primary-200 !bg-primary-50 !py-1 !pl-3 !pr-1.5 !shadow-sm transition-colors hover:!bg-primary-100 focus:!shadow-none focus-visible:!outline-none focus-visible:!ring-2 focus-visible:!ring-primary-600 focus-visible:!ring-offset-2",
          userButtonBox: "!flex-row !items-center !gap-2",
          userButtonOuterIdentifier:
            "!max-w-[140px] !truncate !pl-0 !text-xs !font-semibold !text-primary-900 sm:!max-w-[200px] sm:!text-sm",
          avatarBox: "!h-7 !w-7",
        },
      }}
    />
  );
}

export function AuthControls() {
  return isClerkConfigured ? <ClerkAuthControls /> : <SignedOutLinks />;
}
