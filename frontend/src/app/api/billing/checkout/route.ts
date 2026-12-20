import { LEGAL, PRICE_6MO_USD, PRICE_MONTHLY_USD } from "@/lib/legal";
import { asUser } from "@/server/db";
import { errorResponse, verifiedUserId } from "@/server/identity";
import { getAccount } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({})) as { plan?: string };
    const is6Mo = body.plan === "6mo";

    const email = await verifiedUserId();
    const account = await asUser(email, (db) => getAccount(db));

    const stripeKey = process.env.STRIPE_SECRET_KEY?.trim();
    const priceId = is6Mo
      ? process.env.STRIPE_PRICE_ID_6MO?.trim()
      : process.env.STRIPE_PRICE_ID_MONTHLY?.trim();

    if (!stripeKey || !priceId) {
      const subject = is6Mo
        ? `MinLane 6-Month Plan ($${PRICE_6MO_USD}) — ${account.tenant_name}`
        : `MinLane Monthly Plan ($${PRICE_MONTHLY_USD}/mo) — ${account.tenant_name}`;
      return Response.json({
        configured: false,
        fallbackMailto: `mailto:${LEGAL.contactEmail}?subject=${encodeURIComponent(subject)}`,
      });
    }

    const origin = process.env.NEXT_PUBLIC_APP_URL?.trim() || LEGAL.website;
    const params = new URLSearchParams({
      mode: "subscription",
      "line_items[0][price]": priceId,
      "line_items[0][quantity]": "1",
      client_reference_id: `sub:${account.tenant_id}`,
      customer_email: email,
      success_url: `${origin}/feed?subscribed=1`,
      cancel_url: `${origin}/settings`,
      allow_promotion_codes: "true",
    });

    const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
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
        { error: data.error?.message ?? "Could not start Stripe checkout." },
        { status: 502 }
      );
    }

    return Response.json({ configured: true, url: data.url });
  } catch (err) {
    return errorResponse(err);
  }
}
