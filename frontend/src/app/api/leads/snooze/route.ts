import { SnoozeSchema } from "@/lib/validators";
import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { getAccountWithAccess, snoozeProject } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** "Later" on the Today page: hide a job until a date for the whole company ({until: null} clears it). */
export async function PUT(request: Request) {
  try {
    const body = SnoozeSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) throw new ApiError(400, "INVALID_INPUT", "Invalid snooze.");

    const userId = await verifiedUserId();
    await asUser(userId, async (db) => {
      const account = await getAccountWithAccess(db);
      await snoozeProject(db, account.tenant_id, body.data.project_id, body.data.until);
    });
    return Response.json(body.data);
  } catch (err) {
    return errorResponse(err);
  }
}
