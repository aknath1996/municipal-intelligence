import { LEGAL } from "@/lib/legal";
import { asUser } from "@/server/db";
import { errorResponse, verifiedUserId } from "@/server/identity";
import { getAccount } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const email = await verifiedUserId();
    const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
    if (!stripeKey) {
      return Response.json({
        configured: false,
        fallbackMailto: `mailto:${LEGAL.contactEmail}?subject=${encodeURIComponent("Manage MinLane Subscription")}`,
      });
    }

    const customerId = await asUser(email, async (db) => {
      const account = await getAccount(db);
      try {
        const { rows } = await db.query<{ stripe_customer_id: string | null }>(
          "SELECT stripe_customer_id FROM tenants WHERE tenant_id = $1::uuid",
          [account.tenant_id]
        );
        return rows[0]?.stripe_customer_id ?? null;
      } catch {
        return null;
      }
    });

    if (!customerId) {
      return Response.json({
        configured: false,
        fallbackMailto: `mailto:${LEGAL.contactEmail}?subject=${encodeURIComponent("Manage MinLane Subscription")}`,
      });
    }

    const origin = process.env.NEXT_PUBLIC_APP_URL?.trim() || LEGAL.website;
    const params = new URLSearchParams({
      customer: customerId,
      return_url: `${origin}/settings`,
    });

    const res = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });

    const data = (await res.json()) as { url?: string; error?: { message?: string } };
    if (!res.ok || !data.url) {
      return Response.json(
        { error: data.error?.message ?? "Could not open Stripe billing portal." },
        { status: 502 }
      );
    }

    return Response.json({ configured: true, url: data.url });
  } catch (err) {
    return errorResponse(err);
  }
}
