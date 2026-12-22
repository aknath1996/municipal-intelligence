import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { auth, currentUser } from "@clerk/nextjs/server";
import { isClerkConfigured } from "@/lib/auth";
import { asUser, pool } from "@/server/db";
import { getAccount } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function currentActor(): Promise<{ userId: string; email: string } | null> {
  if (!isClerkConfigured) return { userId: "dev", email: "admin@minlane.com" };
  const { userId } = await auth();
  if (!userId) return null;
  const user = await currentUser();
  const email = (user?.primaryEmailAddress?.emailAddress ?? "").trim().toLowerCase();
  if (!email) return null;
  return { userId, email };
}

function makeSupportCode(): string {
  const raw = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `ML-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export async function GET() {
  const actor = await currentActor();
  if (!actor) return NextResponse.json({ error: "Sign in required" }, { status: 401 });

  const { rows } = await pool().query<{
    grant_id: string;
    grant_token: string;
    reason: string;
    expires_at: string;
    created_at: string;
  }>(
    `SELECT grant_id, grant_token, reason, expires_at, created_at
       FROM minlane_support_grants
      WHERE user_email = $1
        AND revoked_at IS NULL
        AND expires_at > now()
      ORDER BY created_at DESC
      LIMIT 5`,
    [actor.email]
  );
  return NextResponse.json({ grants: rows });
}

export async function POST(req: Request) {
  const actor = await currentActor();
  if (!actor) return NextResponse.json({ error: "Sign in required" }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { reason?: string; durationHours?: number };
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
  const hours = Math.min(72, Math.max(1, Number(body.durationHours) || 24));
  const token = makeSupportCode();

  let tenantId: string | null = null;
  try {
    const account = await asUser(actor.userId, (db) => getAccount(db));
    tenantId = account?.tenant_id ?? null;
  } catch {
    tenantId = null;
  }

  const { rows } = await pool().query<{
    grant_id: string;
    grant_token: string;
    reason: string;
    expires_at: string;
    created_at: string;
  }>(
    `INSERT INTO minlane_support_grants (tenant_id, user_email, grant_token, reason, expires_at)
     VALUES ($1::uuid, $2, $3, $4, now() + ($5::text || ' hours')::interval)
     RETURNING grant_id, grant_token, reason, expires_at, created_at`,
    [tenantId, actor.email, token, reason, hours]
  );
  return NextResponse.json({ grant: rows[0] }, { status: 201 });
}

export async function DELETE(req: Request) {
  const actor = await currentActor();
  if (!actor) return NextResponse.json({ error: "Sign in required" }, { status: 401 });

  const id = new URL(req.url).searchParams.get("id")?.trim();
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  await pool().query(
    `UPDATE minlane_support_grants
        SET revoked_at = now()
      WHERE grant_id = $1::uuid AND user_email = $2`,
    [id, actor.email]
  );
  return NextResponse.json({ ok: true });
}
