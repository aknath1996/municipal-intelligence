import "server-only";
import { PoolClient } from "pg";
import { Account, LeadFilters, LeadPage, Trade, TRADES } from "@/lib/validators";
import { ApiError } from "./identity";
import { assembleProject, FilingRow, likePattern, ProjectRow } from "./lead-shape";

interface TenantRow {
  tenant_id: string;
  name: string;
  trades: string | null;
  min_priority: number | null;
}

/** First tenant the user belongs to; RLS hides every other tenant. */
export async function getAccount(db: PoolClient): Promise<Account> {
  const { rows } = await db.query<TenantRow>(
    `SELECT t.tenant_id::text, t.name, s.trades, s.min_priority
       FROM tenants t
       LEFT JOIN tenant_subscriptions s ON s.tenant_id = t.tenant_id
      ORDER BY t.name
      LIMIT 1`
  );
  const tenant = rows[0];
  if (!tenant) {
    throw new ApiError(
      403,
      "NO_TENANT",
      "Your sign-in is not linked to a company account yet. Contact admin@minlane.com."
    );
  }
  const parsed: unknown = tenant.trades ? JSON.parse(tenant.trades) : [];
  const trades = (Array.isArray(parsed) ? parsed : []).filter((t): t is Trade =>
    (TRADES as readonly string[]).includes(t)
  );
  return {
    tenant_id: tenant.tenant_id,
    tenant_name: tenant.name,
    trades,
    min_priority: tenant.min_priority ?? 0,
  };
}

export async function getLeads(db: PoolClient, tenantId: string, f: LeadFilters): Promise<LeadPage> {
  const limit = f.limit ?? 25;
  const offset = f.offset ?? 0;
  const { rows } = await db.query<ProjectRow & { total: string }>(
    `WITH lead_rows AS (
        SELECT l.lead_id, l.project_id, l.trade, l.priority_score, l.lead_stage,
               l.estimated_scope_summary
          FROM trade_leads l
          JOIN tenant_trade_leads tl ON tl.lead_id = l.lead_id
         WHERE tl.tenant_id = $1::uuid
           AND l.is_active
           AND ($2::text IS NULL OR l.lead_stage = $2)
           AND ($3::text IS NULL OR l.trade = $3)
     ),
     grouped AS (
        SELECT project_id,
               max(priority_score)::int AS priority,
               min(lead_stage) AS stage,
               json_agg(json_build_object(
                   'lead_id', lead_id, 'trade', trade,
                   'priority_score', priority_score, 'summary', estimated_scope_summary
               )) AS trades
          FROM lead_rows
         GROUP BY project_id
     )
     SELECT g.project_id, g.priority, g.stage, g.trades,
            p.canonical_address, p.jurisdiction, p.zip_code, p.latest_valuation_usd,
            p.latest_area_sqft, p.contractor_raw, p.building_permit_filed_date,
            count(*) OVER () AS total
       FROM grouped g
       JOIN projects p ON p.project_id = g.project_id
      WHERE g.priority >= $4
        AND ($5::text IS NULL
             OR p.canonical_address ILIKE $5
             OR EXISTS (SELECT 1 FROM permits_and_filings f
                         WHERE f.project_id = p.project_id
                           AND (f.project_name ILIKE $5 OR f.external_permit_number ILIKE $5)))
      ORDER BY g.priority DESC, p.latest_valuation_usd DESC NULLS LAST, g.project_id
      LIMIT $6 OFFSET $7`,
    [
      tenantId,
      f.stage ?? null,
      f.trade ?? null,
      f.minPriority ?? 0,
      f.q ? likePattern(f.q) : null,
      limit,
      offset,
    ]
  );

  if (rows.length === 0) return { projects: [], total: 0 };

  const { rows: filings } = await db.query<FilingRow>(
    `SELECT filing_id, project_id, source, external_permit_number, permit_type_raw,
            is_building_permit, status, filed_date, work_description, project_name, source_url
       FROM permits_and_filings
      WHERE project_id = ANY($1::text[])`,
    [rows.map((r) => r.project_id)]
  );
  const byProject = new Map<string, FilingRow[]>();
  for (const filing of filings) {
    byProject.set(filing.project_id, [...(byProject.get(filing.project_id) ?? []), filing]);
  }

  return {
    projects: rows.map((r) => assembleProject(r, byProject.get(r.project_id) ?? [])),
    total: Number(rows[0].total),
  };
}

export async function updateTrades(db: PoolClient, tenantId: string, trades: Trade[]): Promise<void> {
  await db.query("SELECT municipal_update_my_subscription($1::uuid, $2::text[])", [tenantId, trades]);
}
