import { asUser } from "@/server/db";
import { errorResponse, verifiedUserId } from "@/server/identity";
import { getAccount } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const userId = await verifiedUserId();
    return Response.json(await asUser(userId, getAccount));
  } catch (err) {
    return errorResponse(err);
  }
}
