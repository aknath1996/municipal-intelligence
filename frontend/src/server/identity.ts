import "server-only";
import { auth, currentUser } from "@clerk/nextjs/server";
import { isClerkConfigured } from "@/lib/auth";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string
  ) {
    super(message);
  }
}

/**
 * The tenant membership key is the user's *verified* primary email from
 * Clerk (lowercased), matching `municipal-intel upsert-tenant --user-id`.
 * Never accept an identity from the request body or headers.
 */
export async function verifiedUserId(): Promise<string> {
  if (!isClerkConfigured) {
    throw new ApiError(503, "AUTH_NOT_CONFIGURED", "Sign-in is not configured on this server.");
  }
  const { userId } = await auth();
  if (!userId) throw new ApiError(401, "UNAUTHENTICATED", "Sign in to see your leads.");

  const user = await currentUser();
  const email = user?.primaryEmailAddress;
  if (!email || email.verification?.status !== "verified") {
    throw new ApiError(403, "EMAIL_NOT_VERIFIED", "Verify your email address to see your leads.");
  }
  return email.emailAddress.trim().toLowerCase();
}

export function errorResponse(err: unknown): Response {
  if (err instanceof ApiError) {
    return Response.json({ code: err.code, message: err.message }, { status: err.status });
  }
  console.error("Unhandled API error", err instanceof Error ? err.message : err);
  return Response.json({ code: "INTERNAL", message: "Something went wrong." }, { status: 500 });
}
