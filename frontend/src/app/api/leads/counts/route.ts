import { asUser } from "@/server/db";
import { errorResponse, verifiedUserId } from "@/server/identity";
import { getAccountWithAccess, getCounts } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await verifiedUserId();
    const counts = await asUser(userId, async (db) => getCounts(db, (await getAccountWithAccess(db)).tenant_id));
    return Response.json(counts);
  } catch (err) {
    return errorResponse(err);
  }
}
