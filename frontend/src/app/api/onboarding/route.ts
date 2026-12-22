import { TERMS_VERSION } from "@/lib/legal";
import { OnboardingSchema } from "@/lib/validators";
import { notifyOwner } from "@/server/alerts";
import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { verifyTdlrLicense } from "@/server/license";
import { createCompany, getAccount, saveVerifiedLicense } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Creates the signed-in user's company, starts the 14-day trial, and optionally verifies a TDLR license. */
export async function POST(request: Request) {
  try {
    const parsed = OnboardingSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      throw new ApiError(400, "INVALID_INPUT", parsed.error.issues[0]?.message ?? "Please check the form.");
    }
    const input = parsed.data;
    const userId = await verifiedUserId();

    // Check the license before creating anything, so a typo doesn't leave a half-set-up account.
    const license = input.license_number ? await verifyTdlrLicense(input.license_number) : null;

    const account = await asUser(userId, async (db) => {
      const tenantId = await createCompany(db, input, TERMS_VERSION);
      if (license) await saveVerifiedLicense(db, tenantId, license);
      return getAccount(db);
    });
    await notifyOwner(`New 7-Day Trial Signup: ${input.company_name}`, [
      `Company: ${input.company_name}`,
      `Trades: ${input.trades.join(", ")}`,
      `Cities: ${(input.cities ?? []).join(", ") || "All covered Texas cities"}`,
      `User ID: ${userId}`,
    ]);
    return Response.json(account, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
