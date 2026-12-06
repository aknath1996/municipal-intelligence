import { LicenseRequestSchema } from "@/lib/validators";
import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { verifyTdlrLicense } from "@/server/license";
import { getAccount, saveVerifiedLicense } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Verifies a TDLR contractor license for the signed-in user's company (adds the badge). */
export async function POST(request: Request) {
  try {
    const parsed = LicenseRequestSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "INVALID_INPUT", "Enter a license number.");
    const userId = await verifiedUserId();
    const license = await verifyTdlrLicense(parsed.data.license_number);
    const account = await asUser(userId, async (db) => {
      const current = await getAccount(db);
      await saveVerifiedLicense(db, current.tenant_id, license);
      return getAccount(db);
    });
    return Response.json(account);
  } catch (err) {
    return errorResponse(err);
  }
}
