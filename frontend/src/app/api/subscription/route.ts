import { UpdateTradesSchema } from "@/lib/validators";
import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { getAccountWithAccess, updateTrades } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(request: Request) {
  try {
    const body = UpdateTradesSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      throw new ApiError(400, "INVALID_INPUT", body.error.issues[0]?.message ?? "Invalid trades.");
    }

    const userId = await verifiedUserId();
    const account = await asUser(userId, async (db) => {
      const current = await getAccountWithAccess(db);
      await updateTrades(db, current.tenant_id, body.data.trades);
      return getAccountWithAccess(db);
    });
    return Response.json(account);
  } catch (err) {
    return errorResponse(err);
  }
}
