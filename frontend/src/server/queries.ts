import "server-only";
import { PoolClient } from "pg";
import { NEXT_FIVE_CITIES, NEXT_FIVE_LIMIT, NEXT_FIVE_RECORD_DAYS } from "@/lib/next-five";
import { ALERT_THRESHOLD, DFW_TIME_ZONE, TRADE_PERMIT_TIMING } from "@/lib/priority";
import {
  Account,
  CoverageCity,
  LEAD_VIEWS,
  LeadCounts,
  LeadFilters,
  LeadPage,
  LeadProject,
  LeadStatus,
  Trade,
  TRADES,
  VIEW_STATUSES,
} from "@/lib/validators";
import { ApiError } from "./identity";
import { assembleProject, FilingRow, likePattern, ProjectRow } from "./lead-shape";

interface TenantRow {
  tenant_id: string;
  name: string;
  trades: string | null;
  jurisdictions: string | null;
  zip_codes: string | null;
  min_priority: number | null;
  plan_status: Account["plan_status"];
  trial_ends_at: Date | null;
  has_access: boolean;
  license_number: string | null;
  license_type: string | null;
  license_business_name: string | null;
  license_expires_on: Date | null;
  license_verified_at: Date | null;
  outreach_profile: string | null;
}

/** First tenant the user belongs to; RLS hides every other tenant. */
export async function getAccount(db: PoolClient): Promise<Account> {
  const { rows } = await db.query<TenantRow>(
    `SELECT t.tenant_id::text, t.name, s.trades, s.jurisdictions, s.zip_codes, s.min_priority,
            t.plan_status, t.trial_ends_at,
            municipal_tenant_has_lead_access(t.tenant_id) AS has_access,
            t.license_number, t.license_type, t.license_business_name, t.license_expires_on,
            t.license_verified_at, t.outreach_profile
       FROM tenants t
       LEFT JOIN tenant_subscriptions s ON s.tenant_id = t.tenant_id
      ORDER BY t.name
      LIMIT 1`
  );
  const tenant = rows[0];
  if (!tenant) {
    throw new ApiError(403, "NO_TENANT", "Set up your company to start your free trial.");
  }
  const parsed: unknown = tenant.trades ? JSON.parse(tenant.trades) : [];
  const trades = (Array.isArray(parsed) ? parsed : []).filter((t): t is Trade =>
    (TRADES as readonly string[]).includes(t)
  );
  return {
    tenant_id: tenant.tenant_id,
    tenant_name: tenant.name,
    trades,
    cities: parseStringList(tenant.jurisdictions),
    coverage: await getCoverage(db),
    min_priority: tenant.min_priority ?? 0,
    plan_status: tenant.plan_status,
    trial_ends_at: tenant.trial_ends_at?.toISOString() ?? null,
    has_access: tenant.has_access,
    license:
      tenant.license_verified_at && tenant.license_number && tenant.license_type
        ? {
            number: tenant.license_number,
            type: tenant.license_type,
            business_name: tenant.license_business_name ?? "",
            expires_on: tenant.license_expires_on?.toISOString().slice(0, 10) ?? null,
          }
        : null,
    outreach_profile: tenant.outreach_profile,
  };
}

/** Saves how the company introduces itself in call openers (blank clears it). */
export async function setOutreachProfile(db: PoolClient, tenantId: string, profile: string): Promise<void> {
  try {
    await db.query("SELECT municipal_set_my_outreach_profile($1::uuid, $2)", [tenantId, profile]);
  } catch (err) {
    if (pgCode(err) === "22023") throw new ApiError(400, "INVALID_INPUT", (err as Error).message);
    throw err;
  }
}

/** JSON text list column; null/invalid/empty = no restriction. */
function parseStringList(raw: string | null): string[] | null {
  if (!raw) return null;
  const parsed: unknown = JSON.parse(raw);
  const list = Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  return list.length ? list : null;
}

/** Cities MinLane covers right now (coverage_areas is readable by every signed-in user). */
export async function getCoverage(db: PoolClient): Promise<CoverageCity[]> {
  const { rows } = await db.query<CoverageCity>(
    `SELECT jurisdiction, display_name AS name, verifies_trade_permits
       FROM coverage_areas
      WHERE is_live
      ORDER BY display_name`
  );
  return rows;
}

/** Sets which cities the company gets leads for (null = all) and re-assigns its leads. */
export async function setServiceArea(db: PoolClient, tenantId: string, cities: string[] | null): Promise<void> {
  try {
    // Keep the ZIP filter as it is; this call only changes cities.
    await db.query(
      `SELECT municipal_set_my_service_area(
                $1::uuid, $2::text[],
                (SELECT array(SELECT json_array_elements_text(zip_codes::json))
                   FROM tenant_subscriptions WHERE tenant_id = $1::uuid AND zip_codes IS NOT NULL))`,
      [tenantId, cities]
    );
  } catch (err) {
    if (pgCode(err) === "22023") throw new ApiError(400, "INVALID_INPUT", (err as Error).message);
    throw err;
  }
}

/** Lead endpoints call this; RLS enforces the same rule in the database. */
export async function getAccountWithAccess(db: PoolClient): Promise<Account> {
  const account = await getAccount(db);
  if (!account.has_access) {
    throw new ApiError(402, "TRIAL_ENDED", "Your free trial has ended. Contact admin@minlane.com to continue.");
  }
  return account;
}

function pgCode(err: unknown): string | undefined {
  return (err as { code?: string }).code;
}

export async function createCompany(
  db: PoolClient,
  input: {
    company_name: string;
    trades: Trade[];
    cities?: string[];
    zip_codes?: string[];
    company_phone?: string;
    website?: string;
    job_title?: string;
  },
  termsVersion: string
): Promise<string> {
  try {
    const { rows } = await db.query<{ id: string }>(
      "SELECT municipal_create_my_company($1, $2::text[], $3::text[], $4, $5, $6, $7)::text AS id",
      [
        input.company_name,
        input.trades,
        input.zip_codes?.length ? input.zip_codes : null,
        input.company_phone ?? null,
        input.website ?? null,
        input.job_title ?? null,
        termsVersion,
      ]
    );
    const tenantId = rows[0].id;
    if (input.cities?.length) await setServiceArea(db, tenantId, input.cities);
    return tenantId;
  } catch (err) {
    if (pgCode(err) === "23505") throw new ApiError(409, "CONFLICT", (err as Error).message);
    if (pgCode(err) === "22023") throw new ApiError(400, "INVALID_INPUT", (err as Error).message);
    throw err;
  }
}

export async function saveVerifiedLicense(
  db: PoolClient,
  tenantId: string,
  license: { number: string; type: string; business_name: string; expires_on: string | null }
): Promise<void> {
  try {
    await db.query("SELECT municipal_set_my_license($1::uuid, $2, $3, $4, $5::date)", [
      tenantId,
      license.number,
      license.type,
      license.business_name,
      license.expires_on,
    ]);
  } catch (err) {
    if (pgCode(err) === "23505") throw new ApiError(409, "CONFLICT", (err as Error).message);
    throw err;
  }
}

export async function getLeads(db: PoolClient, tenantId: string, f: LeadFilters): Promise<LeadPage> {
  const nextFive = f.preset === "next5";
  const limit = nextFive ? NEXT_FIVE_LIMIT : f.limit ?? 25;
  const offset = nextFive ? 0 : f.offset ?? 0;
  // Inbox (and the default) show only still-open jobs; worked jobs keep their history.
  const view = nextFive || f.outreach ? "inbox" : f.view;
  const statuses = view ? [...VIEW_STATUSES[view]] : null;
  const openOnly = !view || view === "inbox";
  // Match outreachGuidance before counting or paginating, using only the trades shown on each card.
  const { rows } = await db.query<ProjectRow & { total: string }>(
    `WITH lead_rows AS (
        SELECT l.lead_id, l.project_id, l.trade, l.priority_score, l.lead_stage,
               l.estimated_scope_summary, l.same_parcel_permit, tl.created_at AS linked_at
          FROM trade_leads l
          JOIN tenant_trade_leads tl ON tl.lead_id = l.lead_id
         WHERE tl.tenant_id = $1::uuid
           AND (l.is_active OR NOT $9::boolean)
           AND ($2::text IS NULL OR l.lead_stage = $2)
           AND ($3::text IS NULL OR l.trade = $3)
     ),
     grouped AS (
        SELECT project_id,
               max(priority_score)::int AS priority,
               min(lead_stage) AS stage,
               min(linked_at) AS first_seen,
               bool_or(same_parcel_permit IS NOT NULL) AS same_parcel_flag,
               json_agg(json_build_object(
                   'lead_id', lead_id, 'trade', trade,
                   'priority_score', priority_score, 'summary', estimated_scope_summary,
                   'same_parcel_permit', same_parcel_permit
               )) AS trades
          FROM lead_rows
         GROUP BY project_id
     )
     SELECT g.project_id, g.priority, g.stage, g.trades, g.first_seen, s.status, s.updated_at AS status_updated_at,
            s.note AS status_note,
            p.canonical_address, p.jurisdiction, p.zip_code, p.latest_valuation_usd,
            p.latest_area_sqft, p.contractor_raw, p.building_permit_filed_date, p.signal_filing_id,
            p.signal_check, p.other_building_permits, p.size_band,
            p.latitude, p.longitude,
            count(*) OVER () AS total
       FROM grouped g
       JOIN projects p ON p.project_id = g.project_id
       LEFT JOIN tenant_project_status s ON s.tenant_id = $1::uuid AND s.project_id = g.project_id
       LEFT JOIN permits_and_filings sf ON sf.filing_id = p.signal_filing_id
       LEFT JOIN LATERAL (
         SELECT timezone('UTC', CASE
           WHEN sf.filing_id IS NOT NULL THEN sf.filed_date
           WHEN g.stage = 'EARLY_TDLR_REGISTRATION'
           THEN max(f.filed_date) FILTER (WHERE f.source = 'TDLR_TABS')
           ELSE coalesce(p.building_permit_filed_date, max(f.filed_date) FILTER (WHERE f.is_building_permit))
         END)::date AS record_date
         FROM permits_and_filings f
         WHERE ($11::text[] IS NOT NULL OR $15::text IS NOT NULL) AND f.project_id = g.project_id
       ) signal ON true
       LEFT JOIN LATERAL (
          -- The soonest trade's timing, as outreachGuidance picks it (lowest median, trade order breaks ties).
          SELECT count(*) = count(median) AS has_all_timings,
                 min(median) AS earliest_median,
                 (array_agg(p75 ORDER BY median, trade_order) FILTER (WHERE median IS NOT NULL))[1] AS soonest_p75
           FROM (
             SELECT coalesce(round(t.median_days),
                      CASE WHEN p.jurisdiction = 'Dallas, TX'
                         THEN ($16::jsonb -> (entry.value ->> 'trade') ->> 'median')::numeric END) AS median,
                     coalesce(round(t.p75_days),
                       CASE WHEN p.jurisdiction = 'Dallas, TX'
                         THEN ($16::jsonb -> (entry.value ->> 'trade') ->> 'p75')::numeric END) AS p75,
                     array_position($18::text[], entry.value ->> 'trade') AS trade_order
               FROM json_array_elements(g.trades) AS entry(value)
               LEFT JOIN trade_permit_timing t
                 ON t.jurisdiction = p.jurisdiction AND t.trade = entry.value ->> 'trade'
               WHERE $15::text IS NOT NULL AND g.stage = 'MISSING_TRADE_PERMIT'
           ) timings
       ) outreach ON true
       LEFT JOIN LATERAL (
          SELECT timezone($13, now())::date - signal.record_date AS age
       ) record ON true
      WHERE g.priority >= $4
        AND ($8::text[] IS NULL OR coalesce(s.status, 'NEW') = ANY($8::text[]))
        AND ($5::text IS NULL
             OR p.canonical_address ILIKE $5
             OR p.contractor_raw ILIKE $5
             OR EXISTS (SELECT 1 FROM permits_and_filings f
                          LEFT JOIN permit_hydration h ON h.filing_id = f.filing_id
                         WHERE f.project_id = p.project_id
                           AND (f.project_name ILIKE $5
                                OR f.external_permit_number ILIKE $5
                                OR f.contractor_raw ILIKE $5
                                OR h.licensed_contractor_name ILIKE $5
                                OR h.applicant_company ILIKE $5)))
        AND ($10::text IS NULL OR p.jurisdiction = $10)
        AND ($14::int IS NULL OR p.latest_area_sqft >= $14::int)
        AND ($17::text IS NULL OR p.size_band = $17::text)
        AND (NOT $19::boolean OR NOT EXISTS (
             SELECT 1 FROM tenant_project_snooze z
              WHERE z.tenant_id = $1::uuid AND z.project_id = g.project_id
                AND z.until > timezone($13, now())::date))
        -- Mirrors outreachGuidance() in lib/priority.ts, step for step.
        AND ($15::text IS NULL OR $15::text = CASE
          WHEN p.signal_check = 'CLOSED' THEN 'deprioritize'
          WHEN p.signal_check IS NOT NULL OR g.same_parcel_flag THEN 'verify'
          WHEN g.stage = 'EARLY_TDLR_REGISTRATION' THEN 'research'
          WHEN g.stage = 'NEW_COMMERCIAL_PERMIT' THEN 'verify'
          WHEN NOT coalesce(outreach.has_all_timings, false) OR record.age IS NULL OR record.age < 0 THEN 'verify'
          WHEN record.age <= outreach.earliest_median THEN 'call'
          WHEN record.age <= outreach.soonest_p75 THEN 'verify'
          ELSE 'deprioritize'
        END)
        AND ($11::text[] IS NULL OR (
             p.jurisdiction = ANY($11::text[])
             AND g.stage IN ('MISSING_TRADE_PERMIT', 'EARLY_TDLR_REGISTRATION')
             AND p.signal_check IS NULL AND NOT g.same_parcel_flag
             AND signal.record_date > timezone($13, now())::date - $12::int
             AND signal.record_date <= timezone($13, now())::date))
      ORDER BY CASE WHEN $11::text[] IS NOT NULL THEN signal.record_date END DESC NULLS LAST,
               g.priority DESC, p.latest_valuation_usd DESC NULLS LAST, g.project_id
      LIMIT $6 OFFSET $7`,
    [
      tenantId,
      f.stage ?? null,
      f.trade ?? null,
      nextFive ? Math.max(ALERT_THRESHOLD, f.minPriority ?? 0) : f.minPriority ?? 0,
      f.q ? likePattern(f.q) : null,
      limit,
      offset,
      statuses,
      openOnly,
      f.city ?? null,
      nextFive ? [...NEXT_FIVE_CITIES] : null,
      NEXT_FIVE_RECORD_DAYS,
      DFW_TIME_ZONE,
      f.minAreaSqft ?? null,
      f.outreach ?? null,
      TRADE_PERMIT_TIMING,
      f.sizeBand ?? null,
      [...TRADES],
      f.snoozed === "hide",
    ]
  );

  if (rows.length === 0) return { projects: [], total: 0 };

  const timingByCity = await getTiming(db, [...new Set(rows.map((r) => r.jurisdiction))]);

  const { rows: filings } = await db.query<FilingRow>(
    `SELECT f.filing_id, f.project_id, f.source, f.external_permit_number, f.permit_type_raw, f.trade,
            f.is_building_permit, coalesce(f.verified_closed_status, h.portal_status, f.status) AS status,
            f.filed_date, f.work_description, f.project_name,
            coalesce(f.verified_closed_source_url, h.portal_record_url, f.source_url) AS source_url,
            coalesce(f.contractor_raw, h.licensed_contractor_name) AS contractor_raw,
            h.licensed_contractor_license AS hydrated_license,
            h.applicant_company AS hydrated_applicant,
            coalesce(c_gc.business_phone, c_raw.business_phone) AS hydrated_contractor_phone,
            coalesce(c_gc.business_website, c_raw.business_website) AS hydrated_contractor_website,
            coalesce(c_gc.estimating_email, c_raw.estimating_email) AS hydrated_contractor_estimating_email,
            coalesce(c_gc.estimating_phone, c_raw.estimating_phone) AS hydrated_contractor_estimating_phone,
            coalesce(c_gc.estimator_name, c_raw.estimator_name) AS hydrated_contractor_estimator_name,
            coalesce(c_gc.estimator_title, c_raw.estimator_title) AS hydrated_contractor_estimator_title,
            coalesce(c_gc.bid_portal_url, c_raw.bid_portal_url) AS hydrated_contractor_bid_portal_url,
            coalesce(c_gc.bid_desk_source, c_raw.bid_desk_source) AS hydrated_contractor_bid_desk_source,
            c_app.business_phone AS hydrated_applicant_phone,
            c_app.business_website AS hydrated_applicant_website,
            c_app.estimating_email AS hydrated_applicant_estimating_email,
            c_app.estimating_phone AS hydrated_applicant_estimating_phone,
            c_app.estimator_name AS hydrated_applicant_estimator_name,
            c_app.estimator_title AS hydrated_applicant_estimator_title,
            c_app.bid_portal_url AS hydrated_applicant_bid_portal_url,
            c_app.bid_desk_source AS hydrated_applicant_bid_desk_source,
            c_df.business_phone AS hydrated_design_firm_phone,
            c_df.business_website AS hydrated_design_firm_website,
            c_df.estimating_email AS hydrated_design_firm_estimating_email,
            c_df.estimating_phone AS hydrated_design_firm_estimating_phone,
            c_df.estimator_name AS hydrated_design_firm_estimator_name,
            c_df.estimator_title AS hydrated_design_firm_estimator_title,
            c_df.bid_portal_url AS hydrated_design_firm_bid_portal_url,
            c_df.bid_desk_source AS hydrated_design_firm_bid_desk_source,
            f.tdlr_parties, f.tdlr_schedule
       FROM permits_and_filings f
       LEFT JOIN permit_hydration h ON h.filing_id = f.filing_id
       LEFT JOIN contractors c_gc ON c_gc.contractor_id = h.contractor_id
       LEFT JOIN LATERAL (
         SELECT business_phone, business_website, estimating_email, estimating_phone,
                estimator_name, estimator_title, bid_portal_url, bid_desk_source
           FROM contractors
          WHERE normalized_name = btrim(regexp_replace(lower(f.contractor_raw), '[^a-z0-9]+', ' ', 'g'))
            AND (business_phone IS NOT NULL OR business_website IS NOT NULL OR estimating_email IS NOT NULL OR bid_portal_url IS NOT NULL)
          LIMIT 1
       ) c_raw ON f.contractor_raw IS NOT NULL AND h.contractor_id IS NULL
       LEFT JOIN LATERAL (
         SELECT business_phone, business_website, estimating_email, estimating_phone,
                estimator_name, estimator_title, bid_portal_url, bid_desk_source
           FROM contractors
          WHERE normalized_name = btrim(regexp_replace(lower(h.applicant_company), '[^a-z0-9]+', ' ', 'g'))
            AND (business_phone IS NOT NULL OR business_website IS NOT NULL OR estimating_email IS NOT NULL OR bid_portal_url IS NOT NULL)
          LIMIT 1
       ) c_app ON h.applicant_company IS NOT NULL
       LEFT JOIN LATERAL (
         SELECT business_phone, business_website, estimating_email, estimating_phone,
                estimator_name, estimator_title, bid_portal_url, bid_desk_source
           FROM contractors
          WHERE normalized_name = btrim(regexp_replace(lower(f.tdlr_parties ->> 'design_firm'), '[^a-z0-9]+', ' ', 'g'))
            AND (business_phone IS NOT NULL OR business_website IS NOT NULL OR estimating_email IS NOT NULL OR bid_portal_url IS NOT NULL)
          LIMIT 1
       ) c_df ON (f.tdlr_parties ->> 'design_firm') IS NOT NULL
      WHERE f.project_id = ANY($1::text[])`,
    [rows.map((r) => r.project_id)]
  );
  const byProject = new Map<string, FilingRow[]>();
  for (const filing of filings) {
    byProject.set(filing.project_id, [...(byProject.get(filing.project_id) ?? []), filing]);
  }

  return {
    projects: rows.map((r) => {
      const project = assembleProject(r, byProject.get(r.project_id) ?? []);
      const timing = timingByCity.get(r.jurisdiction);
      return timing ? { ...project, timing } : project;
    }),
    total: nextFive ? rows.length : Number(rows[0].total),
  };
}

type CityTiming = NonNullable<LeadProject["timing"]>;

/** Bid-window timings the pipeline measured per city (trade_permit_timing). */
async function getTiming(db: PoolClient, cities: string[]): Promise<Map<string, CityTiming>> {
  const { rows } = await db.query<{ jurisdiction: string; trade: Trade; median: string; p75: string }>(
    `SELECT jurisdiction, trade, median_days AS median, p75_days AS p75
       FROM trade_permit_timing
      WHERE jurisdiction = ANY($1::text[])`,
    [cities]
  );
  const byCity = new Map<string, CityTiming>();
  for (const r of rows) {
    const timing = byCity.get(r.jurisdiction) ?? {};
    timing[r.trade] = { median: Math.round(Number(r.median)), p75: Math.round(Number(r.p75)) };
    byCity.set(r.jurisdiction, timing);
  }
  return byCity;
}

export async function updateTrades(db: PoolClient, tenantId: string, trades: Trade[]): Promise<void> {
  await db.query("SELECT municipal_update_my_subscription($1::uuid, $2::text[])", [tenantId, trades]);
}

/** Number of jobs in each inbox tab (inbox counts only still-open jobs). */
export async function getCounts(db: PoolClient, tenantId: string): Promise<LeadCounts> {
  const { rows } = await db.query<{ status: LeadStatus; n: string }>(
    `WITH jobs AS (
        SELECT l.project_id, bool_or(l.is_active) AS open
          FROM trade_leads l
          JOIN tenant_trade_leads tl ON tl.lead_id = l.lead_id
         WHERE tl.tenant_id = $1::uuid
         GROUP BY l.project_id
     )
     SELECT coalesce(s.status, 'NEW') AS status, count(*) AS n
       FROM jobs j
       LEFT JOIN tenant_project_status s ON s.tenant_id = $1::uuid AND s.project_id = j.project_id
      WHERE j.open OR s.status IS NOT NULL
      GROUP BY 1`,
    [tenantId]
  );
  const byStatus = new Map(rows.map((r) => [r.status, Number(r.n)]));
  const counts = {} as LeadCounts;
  for (const view of LEAD_VIEWS) {
    counts[view] = VIEW_STATUSES[view].reduce((n, s) => n + (byStatus.get(s) ?? 0), 0);
  }
  return counts;
}

/** "Later": hides a job from Today until `until` (null clears it). */
export async function snoozeProject(db: PoolClient, tenantId: string, projectId: string, until: string | null): Promise<void> {
  try {
    await db.query("SELECT municipal_snooze_project($1::uuid, $2, $3::date)", [tenantId, projectId, until]);
  } catch (err) {
    if (pgCode(err) === "42501") throw new ApiError(404, "NOT_FOUND", "That job is not in your leads.");
    if (pgCode(err) === "22023") throw new ApiError(400, "INVALID_INPUT", (err as Error).message);
    throw err;
  }
}

export async function setStatus(
  db: PoolClient,
  tenantId: string,
  projectId: string,
  status: LeadStatus
): Promise<void> {
  try {
    await db.query("SELECT municipal_set_project_status($1::uuid, $2, $3)", [tenantId, projectId, status]);
  } catch (err) {
    if ((err as { code?: string }).code === "42501") {
      throw new ApiError(404, "NOT_FOUND", "That job is not in your leads.");
    }
    throw err;
  }
}

export async function setProjectNote(
  db: PoolClient,
  tenantId: string,
  projectId: string,
  note: string | null
): Promise<void> {
  try {
    await db.query("SELECT municipal_set_project_note($1::uuid, $2, $3)", [tenantId, projectId, note]);
  } catch (err) {
    if (pgCode(err) === "42501") throw new ApiError(404, "NOT_FOUND", "That job is not in your leads.");
    if (pgCode(err) === "22023") throw new ApiError(400, "INVALID_INPUT", (err as Error).message);
    throw err;
  }
}
