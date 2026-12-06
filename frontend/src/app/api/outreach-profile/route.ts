import { OutreachProfileSchema } from "@/lib/validators";
import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { getAccount, setOutreachProfile } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Saves how the company introduces itself in call openers ("" clears it). */
export async function PUT(request: Request) {
  try {
    const body = OutreachProfileSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      throw new ApiError(400, "INVALID_INPUT", body.error.issues[0]?.message ?? "Invalid company introduction.");
    }
    const userId = await verifiedUserId();
    const account = await asUser(userId, async (db) => {
      const current = await getAccount(db);
      await setOutreachProfile(db, current.tenant_id, body.data.outreach_profile);
      return getAccount(db);
    });
    return Response.json(account);
  } catch (err) {
    return errorResponse(err);
  }
}
