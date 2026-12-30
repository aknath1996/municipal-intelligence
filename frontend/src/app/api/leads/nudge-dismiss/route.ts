import { z } from "zod";
import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { getAccountWithAccess } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NudgeDismissSchema = z.object({
  project_id: z.string().min(1).max(300),
  status: z.enum(["CONTACTED", "BIDDING"]),
});

export async function PUT(request: Request) {
  try {
    const body = NudgeDismissSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) throw new ApiError(400, "INVALID_INPUT", "Invalid nudge dismiss request.");

    const userId = await verifiedUserId();
    await asUser(userId, async (db) => {
      const account = await getAccountWithAccess(db);
      await db.query("SELECT municipal_dismiss_nudge($1::uuid, $2, $3)", [
        account.tenant_id,
        body.data.project_id,
        body.data.status,
      ]);
    });
    return Response.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
