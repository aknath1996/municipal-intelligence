import { z } from "zod";
import { lookupAccelaPermit } from "@/server/accela-lookup";
import { asUser } from "@/server/db";
import { ApiError, errorResponse, verifiedUserId } from "@/server/identity";
import { getAccountWithAccess } from "@/server/queries";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  project_id: z.string().min(1).max(300),
});

interface TargetRow {
  tenant_id: string;
  project_id: string;
  jurisdiction: string;
  filing_id: string;
  external_permit_number: string;
  cached_url: string | null;
  cached_status: string | null;
  cached_gc: string | null;
  cached_applicant: string | null;
  hydrated_at: Date | null;
  last_error: string | null;
}

const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * On-demand single-permit Accela lookup: checks Neon's 7-day cache first,
 * otherwise fetches the official city record, saves business-only details
 * via municipal_save_permit_hydration(), and returns the live result.
 */
export async function POST(request: Request) {
  try {
    const parsed = BodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "INVALID_INPUT", "Invalid project_id.");

    const userId = await verifiedUserId();

    const target = await asUser(userId, async (db): Promise<TargetRow> => {
      const account = await getAccountWithAccess(db);
      const { rows } = await db.query<Omit<TargetRow, "tenant_id">>(
        `SELECT p.project_id, p.jurisdiction, f.filing_id, f.external_permit_number,
                h.portal_record_url AS cached_url, h.portal_status AS cached_status,
                h.licensed_contractor_name AS cached_gc, h.applicant_company AS cached_applicant,
                h.hydrated_at, h.last_error
           FROM projects p
           JOIN permits_and_filings f ON f.filing_id = p.signal_filing_id
           LEFT JOIN permit_hydration h ON h.filing_id = f.filing_id
          WHERE p.project_id = $1
            AND f.is_building_permit = TRUE
            AND EXISTS (
              SELECT 1 FROM tenant_trade_leads ttl
              JOIN trade_leads tl ON tl.lead_id = ttl.lead_id
              WHERE ttl.tenant_id = $2::uuid AND tl.project_id = p.project_id
            )
          LIMIT 1`,
        [parsed.data.project_id, account.tenant_id]
      );
      const row = rows[0];
      if (!row) throw new ApiError(404, "NOT_FOUND", "Building permit not found for this lead.");
      return { ...row, tenant_id: account.tenant_id };
    });

    const isFreshCache =
      target.hydrated_at &&
      !target.last_error &&
      Date.now() - target.hydrated_at.getTime() < CACHE_TTL_MS;

    if (isFreshCache) {
      return Response.json({
        cached: true,
        portal_status: target.cached_status,
        contractor: target.cached_gc,
        applicant: target.cached_applicant,
        record_url: target.cached_url,
      });
    }

    const result = await lookupAccelaPermit(target.jurisdiction, target.external_permit_number);

    await asUser(userId, async (db) => {
      await db.query(
        `SELECT municipal_save_permit_hydration($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          target.tenant_id,
          target.project_id,
          target.filing_id,
          result.portal_family,
          result.portal_record_url,
          result.portal_status,
          result.licensed_contractor_name,
          result.licensed_contractor_role,
          result.licensed_contractor_license,
          result.applicant_company,
          result.signal_check,
          result.last_error,
        ]
      );
    });

    if (result.last_error) {
      throw new ApiError(502, "PORTAL_LOOKUP_FAILED", result.last_error);
    }

    return Response.json({
      cached: false,
      portal_status: result.portal_status,
      contractor: result.licensed_contractor_name,
      applicant: result.applicant_company,
      record_url: result.portal_record_url,
    });
  } catch (err) {
    return errorResponse(err);
  }
}
