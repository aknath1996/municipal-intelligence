import { LeadFiltersSchema } from "@/lib/validators";
import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { getAccountWithAccess, getLeads } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const filters = LeadFiltersSchema.safeParse(params);
    if (!filters.success) throw new ApiError(400, "INVALID_INPUT", "Invalid filters.");

    const userId = await verifiedUserId();
    const page = await asUser(userId, async (db) => {
      const account = await getAccountWithAccess(db);
      return getLeads(db, account.tenant_id, filters.data);
    });
    return Response.json(page);
  } catch (err) {
    return errorResponse(err);
  }
}
