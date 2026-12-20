import { createHmac, timingSafeEqual } from "crypto";
import { pool } from "@/server/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function verifyStripeSignature(payload: string, header: string | null, secret: string): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(",").map((kv) => {
      const idx = kv.indexOf("=");
      return idx > 0 ? [kv.slice(0, idx).trim(), kv.slice(idx + 1).trim()] : ["", ""];
    })
  );
  const ts = parts["t"];
  const sig = parts["v1"];
  if (!ts || !sig) return false;
  const ageSec = Math.abs(Math.floor(Date.now() / 1000) - Number(ts));
  if (!Number.isFinite(ageSec) || ageSec > 300) return false;

  const expected = createHmac("sha256", secret).update(`${ts}.${payload}`).digest("hex");
  const a = Buffer.from(sig, "hex");
  const b = Buffer.from(expected, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Stripe webhook handler for:
 * 1. $79/mo company subscriptions (`client_reference_id = "sub:{tenant_id}"` + subscription lifecycle events)
 * 2. $19 single-lead unlocks (`client_reference_id = "{user_key}_{project_id}"`)
 */
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return Response.json({ error: "STRIPE_WEBHOOK_SECRET is not configured" }, { status: 503 });
  }

  const rawBody = await request.text();
  if (!verifyStripeSignature(rawBody, request.headers.get("stripe-signature"), secret)) {
    return Response.json({ error: "Invalid Stripe signature" }, { status: 400 });
  }

  let event: {
    type?: string;
    data?: {
      object?: {
        id?: string;
        client_reference_id?: string | null;
        amount_total?: number | null;
        customer?: string | null;
        subscription?: string | null;
        status?: string | null;
      };
    };
  };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const obj = event.data?.object;
  if (event.type === "checkout.session.completed" && obj) {
    const ref = obj.client_reference_id?.trim() ?? "";
    if (ref.startsWith("sub:")) {
      const tenantId = ref.slice(4).trim();
      if (tenantId) {
        await pool().query(
          "SELECT municipal_sync_tenant_billing($1::uuid, 'ACTIVE', $2, $3)",
          [tenantId, obj.customer ?? null, obj.subscription ?? null]
        );
      }
    } else {
      const splitAt = ref.indexOf("_");
      if (splitAt > 0 && splitAt < ref.length - 1) {
        const userKey = ref.slice(0, splitAt);
        const projectId = ref.slice(splitAt + 1);
        await pool().query(
          "SELECT municipal_record_lead_unlock($1, $2, $3, $4)",
          [userKey, projectId, obj.id ?? "", obj.amount_total ?? 1900]
        );
      }
    }
  } else if (event.type === "customer.subscription.updated" && obj?.customer) {
    const stripeStatus = (obj.status ?? "").toLowerCase();
    const mapped =
      stripeStatus === "active" || stripeStatus === "trialing"
        ? "ACTIVE"
        : stripeStatus === "past_due" || stripeStatus === "unpaid"
          ? "PAST_DUE"
          : "FREE_WEEKLY";
    await pool().query(
      "SELECT municipal_sync_tenant_billing_by_customer($1, $2, $3)",
      [obj.customer, mapped, obj.id ?? null]
    );
  } else if (event.type === "customer.subscription.deleted" && obj?.customer) {
    await pool().query(
      "SELECT municipal_sync_tenant_billing_by_customer($1, 'FREE_WEEKLY', $2)",
      [obj.customer, obj.id ?? null]
    );
  }

  return Response.json({ received: true });
}
