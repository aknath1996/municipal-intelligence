"use client";

import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import { ArrowRight } from "lucide-react";
import { isClerkConfigured } from "@/lib/auth";
import { TRIAL_DAYS } from "@/lib/legal";

const SIZES = {
  lg: "px-6 py-3 text-base",
  md: "px-4 py-2 text-sm",
} as const;

interface TrialCtaProps {
  size?: keyof typeof SIZES;
  tone?: "primary" | "light";
  label?: string;
  className?: string;
}

function CtaLink({ signedIn, size = "lg", tone = "primary", label, className = "" }: TrialCtaProps & { signedIn: boolean }) {
  const base = `inline-flex items-center justify-center gap-2 rounded-lg font-semibold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${SIZES[size]} ${className}`;
  const color =
    tone === "primary"
      ? "bg-primary-600 text-white hover:bg-primary-700 focus-visible:ring-primary-600"
      : "bg-white text-primary-800 hover:bg-primary-50 focus-visible:ring-white";
  return (
    <Link href={signedIn ? "/feed" : "/sign-up"} className={`${base} ${color}`}>
      {signedIn ? "Go to my leads" : (label ?? `Start free ${TRIAL_DAYS}-day trial`)}
      <ArrowRight aria-hidden className="h-4 w-4" />
    </Link>
  );
}

function ClerkCta(props: TrialCtaProps) {
  const { isLoaded, isSignedIn } = useAuth();
  return <CtaLink {...props} signedIn={Boolean(isLoaded && isSignedIn)} />;
}

/**
 * The single primary action. The trial link is server-rendered and always
 * visible; it switches to "Go to my leads" only once Clerk confirms a session
 * (Clerk's <SignedOut> would render nothing while loading).
 */
export function TrialCta(props: TrialCtaProps) {
  return isClerkConfigured ? <ClerkCta {...props} /> : <CtaLink {...props} signedIn={false} />;
}

function Bar() {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 p-3 backdrop-blur sm:hidden">
      <CtaLink signedIn={false} size="md" className="w-full" />
      <p className="mt-1 text-center text-[11px] text-slate-500">No credit card · Cancel anytime</p>
    </div>
  );
}

function ClerkBar() {
  const { isLoaded, isSignedIn } = useAuth();
  return isLoaded && isSignedIn ? null : <Bar />;
}

/** Fixed bottom bar on small screens so the trial is always one tap away (hidden once signed in). */
export function MobileTrialBar() {
  return isClerkConfigured ? <ClerkBar /> : <Bar />;
}
