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
  return isLoaded && isSignedIn ? <UserButton /> : <SignedOutLinks />;
}

export function AuthControls() {
  return isClerkConfigured ? <ClerkAuthControls /> : <SignedOutLinks />;
}
