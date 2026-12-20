import { asUser } from "@/server/db";
import { errorResponse, verifiedUserId } from "@/server/identity";
import { getAccount, getCounts } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await verifiedUserId();
    // Always return real counts — gated users see how many leads exist (conversion pressure).
    const counts = await asUser(userId, async (db) => getCounts(db, (await getAccount(db)).tenant_id));
    return Response.json(counts);
  } catch (err) {
    return errorResponse(err);
  }
}
