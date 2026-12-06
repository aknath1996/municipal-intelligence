/** Clerk is enabled only when real keys are present; otherwise the app runs in demo mode. */
const key = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";

export const isClerkConfigured =
  /^pk_(test|live)_[A-Za-z0-9+/=_-]{20,}$/.test(key) && !/x{3,}/i.test(key);
