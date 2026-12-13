import { z } from "zod";
import { pool } from "@/server/db";
import { ApiError, errorResponse } from "@/server/identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UnsubscribeSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address.").max(254),
});

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get("content-type") ?? "";
    let email = "";
    if (contentType.includes("application/json")) {
      const body = await request.json().catch(() => null);
      email = typeof body?.email === "string" ? body.email : "";
    } else {
      const url = new URL(request.url);
      email = url.searchParams.get("email") ?? "";
    }

    const parsed = UnsubscribeSchema.safeParse({ email });
    if (!parsed.success) {
      throw new ApiError(400, "INVALID_INPUT", parsed.error.issues[0]?.message ?? "Please enter a valid email address.");
    }

    const { rows } = await pool().query<{ email: string }>(
      "SELECT municipal_unsubscribe_email($1) AS email",
      [parsed.data.email]
    );
    return Response.json({ ok: true, email: rows[0]?.email ?? parsed.data.email.toLowerCase() });
  } catch (err) {
    return errorResponse(err);
  }
}
