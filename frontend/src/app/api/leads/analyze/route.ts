import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { getAccount } from "@/server/queries";
import { STAGE_LABELS, TRADE_LABELS } from "@/lib/validators";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ProjectRow {
  canonical_address: string;
  jurisdiction: string;
  latest_valuation_usd: string | null;
  latest_area_sqft: number | null;
  lead_stage: string;
  trade: string;
  estimated_scope_summary: string | null;
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({})) as { project_id?: string };
    if (!body.project_id) throw new ApiError(400, "INVALID_INPUT", "project_id is required");

    const userId = await verifiedUserId();

    const { address, jurisdiction, valuationUsd, sqft, stage, trades, scope } = await asUser(
      userId,
      async (db) => {
        const account = await getAccount(db);
        if (!account.has_access) throw new ApiError(402, "TRIAL_ENDED", "Active subscription required for AI insights.");

        const { rows } = await db.query<ProjectRow>(
          `SELECT p.canonical_address, p.jurisdiction,
                  p.latest_valuation_usd, p.latest_area_sqft,
                  l.lead_stage, l.trade, l.estimated_scope_summary
             FROM projects p
             JOIN trade_leads l ON l.project_id = p.project_id
             JOIN tenant_trade_leads tl ON tl.lead_id = l.lead_id
            WHERE p.project_id = $1 AND tl.tenant_id = $2::uuid
            ORDER BY l.priority_score DESC
            LIMIT 5`,
          [body.project_id, account.tenant_id]
        );

        if (rows.length === 0) throw new ApiError(404, "NOT_FOUND", "Project not found in your leads.");

        const r = rows[0];
        return {
          address: r.canonical_address,
          jurisdiction: r.jurisdiction,
          valuationUsd: r.latest_valuation_usd ? Math.round(Number(r.latest_valuation_usd)) : null,
          sqft: r.latest_area_sqft,
          stage: r.lead_stage,
          trades: rows.map((row) => row.trade),
          scope: r.estimated_scope_summary,
        };
      }
    );

    const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
    if (!apiKey) throw new ApiError(503, "NOT_CONFIGURED", "AI analysis is not configured yet.");

    const tradeNames = trades
      .map((t) => TRADE_LABELS[t as keyof typeof TRADE_LABELS] ?? t)
      .join(", ");
    const stageLabel = STAGE_LABELS[stage as keyof typeof STAGE_LABELS] ?? stage;
    const valueStr = valuationUsd
      ? valuationUsd >= 1_000_000
        ? `$${(valuationUsd / 1_000_000).toFixed(1)}M`
        : `$${Math.round(valuationUsd / 1_000)}K`
      : sqft
        ? `${sqft.toLocaleString()} sq ft (value not stated)`
        : "Value not stated";

    const userPrompt = [
      `Analyze this Texas commercial project lead for a commercial MEP contractor (HVAC, electrical, or plumbing specialist):`,
      `Location: ${address}, ${jurisdiction}`,
      `Signal: ${stageLabel}`,
      `Trades needed: ${tradeNames}`,
      `Estimated scale: ${valueStr}`,
      scope ? `Scope: ${scope}` : null,
      ``,
      `Write 2-3 direct, practical sentences: (1) what kind of job this is, (2) the best angle to get on the bid list at this stage, (3) any timing urgency or caution. Skip generic advice. Be specific to the signal type and stage.`,
    ]
      .filter(Boolean)
      .join("\n");

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 300,
        messages: [{ role: "user", content: userPrompt }],
      }),
    });

    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      throw new ApiError(502, "UPSTREAM_ERROR", err.error?.message ?? "AI service error");
    }

    const data = (await res.json()) as {
      content: Array<{ type: string; text?: string }>;
    };
    const analysis = data.content.find((c) => c.type === "text")?.text?.trim() ?? "";

    return Response.json({ analysis });
  } catch (err) {
    return errorResponse(err);
  }
}
