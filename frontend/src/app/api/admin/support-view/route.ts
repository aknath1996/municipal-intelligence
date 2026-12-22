import { NextResponse } from "next/server";
import { auth, currentUser } from "@clerk/nextjs/server";
import { isClerkConfigured } from "@/lib/auth";
import { pool } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ADMIN_EMAILS = new Set(["admin@minlane.com"]);

async function requireAdmin(): Promise<string | null> {
  if (!isClerkConfigured) return "admin@minlane.com";
  const { userId } = await auth();
  if (!userId) return null;
  const user = await currentUser();
  const email = (user?.primaryEmailAddress?.emailAddress ?? "").trim().toLowerCase();
  return ADMIN_EMAILS.has(email) ? email : null;
}

export async function POST(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = (await req.json().catch(() => ({}))) as { token?: string };
  const token = (body.token ?? "").trim().toUpperCase();
  if (!token) return NextResponse.json({ error: "Support key required" }, { status: 400 });

  const { rows: grantRows } = await pool().query<{
    grant_id: string;
    tenant_id: string | null;
    user_email: string;
    reason: string;
    expires_at: string;
    created_at: string;
  }>(
    `SELECT grant_id, tenant_id, user_email, reason, expires_at, created_at
       FROM minlane_support_grants
      WHERE UPPER(grant_token) = $1
        AND revoked_at IS NULL
        AND expires_at > now()
      LIMIT 1`,
    [token]
  );

  const grant = grantRows[0];
  if (!grant) {
    return NextResponse.json({ error: "Support key is invalid, expired, or revoked." }, { status: 404 });
  }

  const tenantRes = grant.tenant_id
    ? await pool().query("SELECT * FROM municipal_admin_inspect_tenant($1::uuid)", [grant.tenant_id])
    : { rows: [] };

  return NextResponse.json({
    grant,
    tenant: tenantRes.rows[0] ?? null,
  });
}
