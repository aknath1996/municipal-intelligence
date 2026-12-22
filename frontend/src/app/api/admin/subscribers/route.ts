import { NextResponse } from "next/server";
import { auth, currentUser } from "@clerk/nextjs/server";
import { z } from "zod";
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

const ActionSchema = z.object({
  tenant_id: z.string().uuid(),
  action: z.enum(["activate", "extend_trial", "downgrade"]),
});

export async function GET() {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const { rows } = await pool().query("SELECT * FROM municipal_admin_list_tenants()");
    return NextResponse.json({ tenants: rows });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Database error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = ActionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  await pool().query("SELECT municipal_admin_update_tenant_plan($1::uuid, $2)", [
    parsed.data.tenant_id,
    parsed.data.action,
  ]);
  return NextResponse.json({ ok: true });
}
