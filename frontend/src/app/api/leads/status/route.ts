import { UpdateStatusSchema } from "@/lib/validators";
import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { getAccountWithAccess, setStatus } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    const body = UpdateStatusSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) throw new ApiError(400, "INVALID_INPUT", "Invalid status update.");

    const userId = await verifiedUserId();
    await asUser(userId, async (db) => {
      const account = await getAccountWithAccess(db);
      await setStatus(db, account.tenant_id, body.data.project_id, body.data.status);
    });
    return Response.json({ project_id: body.data.project_id, status: body.data.status });
  } catch (err) {
    return errorResponse(err);
  }
}
