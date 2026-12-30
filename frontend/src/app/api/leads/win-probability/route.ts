import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { getAccountWithAccess } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface WinProbabilityResult {
  probability: number | null;
  total_outcomes: number;
  wins: number;
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const projectId = url.searchParams.get("project_id")?.trim();
    if (!projectId) throw new ApiError(400, "INVALID_INPUT", "project_id is required.");

    const userId = await verifiedUserId();
    let result: WinProbabilityResult = { probability: null, total_outcomes: 0, wins: 0 };

    await asUser(userId, async (db) => {
      const account = await getAccountWithAccess(db);
      const { rows } = await db.query<{ result: WinProbabilityResult }>(
        "SELECT municipal_win_probability($1::uuid, $2) AS result",
        [account.tenant_id, projectId]
      );
      if (rows[0]?.result) result = rows[0].result;
    });

    return Response.json(result);
  } catch (err) {
    return errorResponse(err);
  }
}
