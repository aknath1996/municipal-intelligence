import { z } from "zod";
import { pool } from "@/server/db";
import { ApiError, errorResponse } from "@/server/identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RadarSignupSchema = z.object({
  email: z.string().trim().email("Please enter a valid work email address.").max(254),
});

export async function POST(request: Request) {
  try {
    const parsed = RadarSignupSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      throw new ApiError(400, "INVALID_INPUT", parsed.error.issues[0]?.message ?? "Please enter a valid email address.");
    }

    const { rows } = await pool().query<{ email: string }>(
      "SELECT municipal_subscribe_monday_radar($1) AS email",
      [parsed.data.email]
    );
    return Response.json({ ok: true, email: rows[0]?.email ?? parsed.data.email.toLowerCase(), plan: "free_weekly" }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
