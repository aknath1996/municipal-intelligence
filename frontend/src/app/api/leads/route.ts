import { FREE_LEAD_PREVIEW_COUNT } from "@/lib/legal";
import { LeadFiltersSchema } from "@/lib/validators";
import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { getAccount, getLeads } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const filters = LeadFiltersSchema.safeParse(params);
    if (!filters.success) throw new ApiError(400, "INVALID_INPUT", "Invalid filters.");

    const userId = await verifiedUserId();
    const page = await asUser(userId, async (db) => {
      const account = await getAccount(db);
      const isGated = !account.has_access;

      const effectiveFilters = isGated
        ? { ...filters.data, limit: FREE_LEAD_PREVIEW_COUNT, offset: 0 }
        : filters.data;

      const result = await getLeads(db, account.tenant_id, effectiveFilters);

      if (!isGated) return result;

      // Strip contact parties so free-tier users see project info but not GC contacts.
      const gated_total = result.total;
      return {
        projects: result.projects.map((p) => ({ ...p, project_parties: undefined })),
        total: result.projects.length, // cap pagination at preview count
        gated: true as const,
        gated_total,
      };
    });
    return Response.json(page);
  } catch (err) {
    return errorResponse(err);
  }
}
