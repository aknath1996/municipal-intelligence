import { UpdateNoteSchema } from "@/lib/validators";
import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { getAccountWithAccess, setProjectNote } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    const body = UpdateNoteSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) throw new ApiError(400, "INVALID_INPUT", "Invalid note (300 characters max).");

    const userId = await verifiedUserId();
    await asUser(userId, async (db) => {
      const account = await getAccountWithAccess(db);
      await setProjectNote(db, account.tenant_id, body.data.project_id, body.data.note);
    });
    return Response.json(body.data);
  } catch (err) {
    return errorResponse(err);
  }
}
