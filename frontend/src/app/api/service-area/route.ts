import { ServiceAreaSchema } from "@/lib/validators";
import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { getAccountWithAccess, setServiceArea } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Sets which covered cities the company gets leads for ({cities: null} = all, including future cities). */
export async function PUT(request: Request) {
  try {
    const body = ServiceAreaSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      throw new ApiError(400, "INVALID_INPUT", body.error.issues[0]?.message ?? "Invalid cities.");
    }

    const userId = await verifiedUserId();
    const account = await asUser(userId, async (db) => {
      const current = await getAccountWithAccess(db);
      await setServiceArea(db, current.tenant_id, body.data.cities);
      return getAccountWithAccess(db);
    });
    return Response.json(account);
  } catch (err) {
    return errorResponse(err);
  }
}
