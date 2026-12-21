import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { TRADES } from "@/lib/validators";
import { asUser, pool } from "@/server/db";
import { verifiedUserId } from "@/server/identity";
import { getAccount } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ADMIN_EMAILS = new Set(["admin@minlane.com"]);

const CreateRfqSchema = z.object({
  project_name: z.string().trim().min(2, "Enter a project name or address").max(160),
  city: z.string().trim().min(2, "Select project city").max(80),
  trade: z.enum(TRADES),
  project_size: z.string().trim().max(80).optional().transform((v) => (v ? v : null)),
  bid_deadline: z.string().trim().min(2, "Select target bid timeline").max(60),
  scope_notes: z.string().trim().max(1500).optional().transform((v) => (v ? v : null)),
  gc_name: z.string().trim().min(2, "Enter your name").max(100),
  gc_company: z.string().trim().min(2, "Enter your company").max(140),
  gc_email: z.string().trim().email("Enter a valid work email").max(160),
  gc_phone: z.string().trim().max(40).optional().transform((v) => (v ? v : null)),
  website: z.string().optional(),
});

const PatchRfqSchema = z.object({
  rfq_id: z.string().min(6).max(40),
  status: z.enum(["ROUTED", "CLAIMED", "QUOTED", "WON", "CLOSED"]),
  routed_partner_org: z.string().trim().min(3).max(120).optional(),
});

function makeRfqId(): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `ML-RFQ-${year}-${suffix}`;
}

async function resolveActor(): Promise<{ email: string; domain: string; isAdmin: boolean; isPaid: boolean } | null> {
  try {
    const email = (await verifiedUserId()).trim().toLowerCase();
    const domain = email.includes("@") ? email.split("@")[1] : "";
    const isAdmin = ADMIN_EMAILS.has(email);
    if (isAdmin) return { email, domain, isAdmin: true, isPaid: true };
    const account = await asUser(email, getAccount).catch(() => null);
    const isPaid = account?.plan_status === "ACTIVE";
    return { email, domain, isAdmin: false, isPaid };
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = CreateRfqSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Please check the required fields." },
      { status: 400 }
    );
  }

  if (parsed.data.website && parsed.data.website.trim().length > 0) {
    return NextResponse.json({ rfq_id: makeRfqId(), status: "NEW" }, { status: 201 });
  }

  const rfqId = makeRfqId();
  const d = parsed.data;

  try {
    await pool().query(
      `INSERT INTO minlane_rfqs (
         rfq_id, project_name, city, state, trade, project_size, bid_deadline,
         scope_notes, gc_name, gc_company, gc_email, gc_phone, status
       ) VALUES ($1,$2,$3,'TX',$4,$5,$6,$7,$8,$9,$10,$11,'NEW')`,
      [
        rfqId,
        d.project_name,
        d.city,
        d.trade,
        d.project_size,
        d.bid_deadline,
        d.scope_notes,
        d.gc_name,
        d.gc_company,
        d.gc_email,
        d.gc_phone,
      ]
    );
    return NextResponse.json({ rfq_id: rfqId, status: "NEW" }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/rfq] DB error:", err);
    return NextResponse.json(
      { error: "Unable to record your bid request right now. Please email hello@minlane.com." },
      { status: 500 }
    );
  }
}

export async function GET() {
  const actor = await resolveActor();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!actor.isAdmin && !actor.isPaid) {
    return NextResponse.json({ rfqs: [], isAdmin: false });
  }

  try {
    const res = actor.isAdmin
      ? await pool().query(
          `SELECT rfq_id, project_name, city, state, trade, project_size, bid_deadline,
                  scope_notes, gc_name, gc_company, gc_email, gc_phone,
                  status, routed_partner_org, claimed_by_email, created_at, updated_at
             FROM minlane_rfqs
            WHERE status <> 'CLOSED'
            ORDER BY created_at DESC
            LIMIT 100`
        )
      : actor.domain
        ? await pool().query(
            `SELECT rfq_id, project_name, city, state, trade, project_size, bid_deadline,
                    scope_notes, gc_name, gc_company, gc_email, gc_phone,
                    status, routed_partner_org, claimed_by_email, created_at, updated_at
               FROM minlane_rfqs
              WHERE status <> 'CLOSED'
                AND lower(routed_partner_org) = lower($1)
              ORDER BY created_at DESC
              LIMIT 100`,
            [actor.domain]
          )
        : { rows: [] };

    return NextResponse.json({ rfqs: res.rows, isAdmin: actor.isAdmin });
  } catch (err) {
    console.error("[GET /api/rfq] DB error:", err);
    return NextResponse.json({ rfqs: [], isAdmin: actor.isAdmin });
  }
}

export async function PATCH(request: NextRequest) {
  const actor = await resolveActor();
  if (!actor) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!actor.isAdmin && !actor.isPaid) {
    return NextResponse.json(
      { error: "Active MinLane subscription required to claim routed GC bid requests." },
      { status: 403 }
    );
  }

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = PatchRfqSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid RFQ update." }, { status: 400 });
  }

  const { rfq_id, status, routed_partner_org } = parsed.data;
  try {
    if (actor.isAdmin && routed_partner_org) {
      const cleanDomain = routed_partner_org.trim().toLowerCase().replace(/^@/, "");
      const res = await pool().query(
        `UPDATE minlane_rfqs
            SET status = $2,
                routed_partner_org = $3,
                updated_at = now()
          WHERE rfq_id = $1
          RETURNING rfq_id, status, routed_partner_org, claimed_by_email`,
        [rfq_id, status, cleanDomain]
      );
      if (res.rowCount === 0) return NextResponse.json({ error: "RFQ not found." }, { status: 404 });
      return NextResponse.json({ rfq: res.rows[0] });
    }

    const res = actor.isAdmin
      ? await pool().query(
          `UPDATE minlane_rfqs
              SET status = $2,
                  claimed_by_email = COALESCE(claimed_by_email, $3),
                  updated_at = now()
            WHERE rfq_id = $1
            RETURNING rfq_id, status, routed_partner_org, claimed_by_email`,
          [rfq_id, status, actor.email]
        )
      : await pool().query(
          `UPDATE minlane_rfqs
              SET status = $2,
                  claimed_by_email = COALESCE(claimed_by_email, $3),
                  updated_at = now()
            WHERE rfq_id = $1
              AND lower(routed_partner_org) = lower($4)
            RETURNING rfq_id, status, routed_partner_org, claimed_by_email`,
          [rfq_id, status, actor.email, actor.domain]
        );

    if (res.rowCount === 0) {
      return NextResponse.json({ error: "RFQ not found or not routed to your company." }, { status: 404 });
    }
    return NextResponse.json({ rfq: res.rows[0] });
  } catch (err) {
    console.error("[PATCH /api/rfq] DB error:", err);
    return NextResponse.json({ error: "Failed to update RFQ." }, { status: 500 });
  }
}
