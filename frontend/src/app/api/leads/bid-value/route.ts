import { z } from "zod";
import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { getAccountWithAccess } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BidValueSchema = z.object({
  project_id: z.string().trim().min(1).max(120),
  bid_value_usd: z.number().min(0).max(999_999_999).nullable(),
});

export async function POST(request: Request) {
  try {
    const parsed = BidValueSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      throw new ApiError(400, "INVALID_INPUT", parsed.error.issues[0]?.message ?? "Invalid bid value.");
    }

    const userId = await verifiedUserId();
    await asUser(userId, async (db) => {
      const account = await getAccountWithAccess(db);
      await db.query(
        "SELECT municipal_set_project_bid_value($1::uuid, $2, $3::numeric)",
        [account.tenant_id, parsed.data.project_id, parsed.data.bid_value_usd]
      );
    });

    return Response.json({
      project_id: parsed.data.project_id,
      bid_value_usd: parsed.data.bid_value_usd,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
