import { z } from "zod";
import { notifyOwner } from "@/server/alerts";
import { pool } from "@/server/db";
import { ApiError, errorResponse } from "@/server/identity";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RadarSignupSchema = z.object({
  email: z.string().trim().email("Please enter a valid work email address.").max(254),
  website: z.string().max(200).optional(), // hidden honeypot field
});

// Simple per-IP sliding window (5 signups / 15 minutes) to deter automated abuse.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const recent = (ipHits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) {
    ipHits.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipHits.set(ip, recent);
  if (ipHits.size > 2000) {
    for (const [k, v] of ipHits) {
      if (v.every((t) => now - t >= WINDOW_MS)) ipHits.delete(k);
    }
  }
  return false;
}

export async function POST(request: Request) {
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    if (isRateLimited(ip)) {
      throw new ApiError(429, "RATE_LIMITED", "Too many signup attempts. Please try again in a few minutes.");
    }

    const parsed = RadarSignupSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      throw new ApiError(400, "INVALID_INPUT", parsed.error.issues[0]?.message ?? "Please enter a valid email address.");
    }

    // Bots that fill the hidden honeypot field get a silent success without writing to Neon.
    if (parsed.data.website && parsed.data.website.trim().length > 0) {
      return Response.json({ ok: true, email: parsed.data.email.toLowerCase(), plan: "free_weekly" }, { status: 201 });
    }

    const { rows } = await pool().query<{ email: string }>(
      "SELECT municipal_subscribe_monday_radar($1) AS email",
      [parsed.data.email]
    );
    const savedEmail = rows[0]?.email ?? parsed.data.email.toLowerCase();
    await notifyOwner(`New Monday Radar Signup: ${savedEmail}`, [
      `Email: ${savedEmail}`,
      `Tier: Free Weekly Monday Radar`,
    ]);
    return Response.json({ ok: true, email: savedEmail, plan: "free_weekly" }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
