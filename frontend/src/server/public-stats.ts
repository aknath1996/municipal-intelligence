import "server-only";
import { pool } from "./db";
import { cleanDallasDescription, headline } from "./lead-shape";

export interface PublicStats {
  openJobs: number;
  newThisWeek: number;
  hvacJobs: number;
  electricalJobs: number;
  plumbingJobs: number;
  statedValueUsd: number;
  dataAsOf: string | null;
}

/**
 * Aggregate-only marketing numbers (migration 0006, municipal_public_stats()):
 * counts and totals, never individual jobs. Returns null if the database is
 * unavailable so the home page still renders.
 */
export async function getPublicStats(): Promise<PublicStats | null> {
  try {
    const { rows } = await pool().query<{
      open_jobs: number;
      new_this_week: number;
      hvac_jobs: number;
      electrical_jobs: number;
      plumbing_jobs: number;
      stated_value_usd: string;
      data_as_of: Date | null;
    }>("SELECT * FROM municipal_public_stats()");
    const r = rows[0];
    if (!r) return null;
    return {
      openJobs: r.open_jobs,
      newThisWeek: r.new_this_week,
      hvacJobs: r.hvac_jobs,
      electricalJobs: r.electrical_jobs,
      plumbingJobs: r.plumbing_jobs,
      statedValueUsd: Number(r.stated_value_usd),
      dataAsOf: r.data_as_of?.toISOString() ?? null,
    };
  } catch (err) {
    console.error("Public stats unavailable", err instanceof Error ? err.message : err);
    return null;
  }
}

export interface PublicCity {
  jurisdiction: string;
  name: string;
  openJobs: number;
  verifies_trade_permits: boolean;
}

/** Covered cities with open-job counts (migration 0008, municipal_public_coverage()); [] if unavailable. */
export async function getPublicCoverage(): Promise<PublicCity[]> {
  try {
    const { rows } = await pool().query<{
      jurisdiction: string;
      display_name: string;
      open_jobs: number;
      verifies_trade_permits: boolean;
    }>(
      `SELECT jurisdiction, display_name, open_jobs, verifies_trade_permits
         FROM municipal_public_coverage()
        ORDER BY verifies_trade_permits DESC, open_jobs DESC, display_name`
    );
    return rows.map((r) => ({
      jurisdiction: r.jurisdiction,
      name: r.display_name,
      openJobs: r.open_jobs,
      verifies_trade_permits: r.verifies_trade_permits,
    }));
  } catch (err) {
    console.error("Public coverage unavailable", err instanceof Error ? err.message : err);
    return [];
  }
}

export interface PublicPreviewItem {
  project_title: string;
  city: string;
  zip_code: string | null;
  estimated_value: number | null;
  sqft: number | null;
  source: "TDLR Pre-Permit" | "City Building Permit";
  filed_date: string;
}

// Defensive scrub so a street number inside a permit description never leaks publicly.
const STREET_ADDRESS_RE = /\b\d{2,6}\s+[A-Za-z0-9.\s]{2,35}\b(?:st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|pkwy|parkway|ln|lane|ct|court|way|hwy|highway|fwy|freeway)\b\.?/gi;

function sanitizePublicTitle(raw: string): string {
  const cleaned = cleanDallasDescription(raw) ?? raw;
  const withoutAddr = cleaned.replace(STREET_ADDRESS_RE, "").replace(/\s+/g, " ").trim();
  const text = withoutAddr.length >= 4 ? withoutAddr : "Commercial project";
  return headline(text);
}

const RESIDENTIAL_TITLE_RE = /\b(?:residential|single[\s-]?family|apartment|dwelling|condo|townhome|duplex)\b/i;

/**
 * Most recent active commercial projects ($100K+ or 2,500+ sq ft), TDLR first,
 * with strictly masked public fields (migration 0026, municipal_public_preview()).
 */
export async function getPublicPreview(limit = 5): Promise<PublicPreviewItem[]> {
  try {
    const { rows } = await pool().query<{
      project_title: string;
      city: string;
      zip_code: string | null;
      estimated_value: number | null;
      sqft: number | null;
      source: string;
      filed_date: Date;
    }>("SELECT * FROM municipal_public_preview($1)", [Math.max(limit * 2, 10)]);

    const mapped = rows.map((r) => ({
      project_title: sanitizePublicTitle(r.project_title),
      city: r.city,
      zip_code: r.zip_code,
      estimated_value: r.estimated_value !== null ? Number(r.estimated_value) : null,
      sqft: r.sqft !== null ? Number(r.sqft) : null,
      source: (r.source === "TDLR Pre-Permit" ? "TDLR Pre-Permit" : "City Building Permit") as PublicPreviewItem["source"],
      filed_date: r.filed_date.toISOString(),
    }));

    const commercialOnly = mapped.filter((m) => !RESIDENTIAL_TITLE_RE.test(m.project_title));
    return (commercialOnly.length >= limit ? commercialOnly : mapped).slice(0, limit);
  } catch (err) {
    console.error("Public preview unavailable", err instanceof Error ? err.message : err);
    return [];
  }
}

export interface CityTradeStats {
  /** Active leads for this city + trade. */
  tradeOpenJobs: number;
  /** Of those, how many had a building permit or TDLR registration filed in the last 7 days. */
  tradeNewThisWeek: number;
  /** All active leads for the city across every trade — an honest fallback when the trade count is 0. */
  cityOpenJobs: number;
  /** Freshest sync time for this city. */
  dataAsOf: string | null;
}

/**
 * Per-city, per-trade counts for the SEO landing pages (migration 0035,
 * municipal_public_city_trade_stats()). Returns null if the database is
 * unavailable so the page still renders without live numbers.
 */
export async function getCityTradeStats(jurisdiction: string, trade: string): Promise<CityTradeStats | null> {
  try {
    const { rows } = await pool().query<{
      trade_open_jobs: number;
      trade_new_this_week: number;
      city_open_jobs: number;
      data_as_of: Date | null;
    }>("SELECT * FROM municipal_public_city_trade_stats($1, $2)", [jurisdiction, trade]);
    const r = rows[0];
    if (!r) return null;
    return {
      tradeOpenJobs: r.trade_open_jobs,
      tradeNewThisWeek: r.trade_new_this_week,
      cityOpenJobs: r.city_open_jobs,
      dataAsOf: r.data_as_of?.toISOString() ?? null,
    };
  } catch (err) {
    console.error("City/trade stats unavailable", err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Masked recent projects for one city + one trade (migration 0035,
 * municipal_public_city_trade_preview()). Same scrubbing as getPublicPreview;
 * [] if unavailable.
 */
export async function getCityTradePreview(jurisdiction: string, trade: string, limit = 5): Promise<PublicPreviewItem[]> {
  try {
    const { rows } = await pool().query<{
      project_title: string;
      city: string;
      zip_code: string | null;
      estimated_value: number | null;
      sqft: number | null;
      source: string;
      filed_date: Date;
    }>("SELECT * FROM municipal_public_city_trade_preview($1, $2, $3)", [jurisdiction, trade, Math.max(limit * 2, 10)]);

    const mapped = rows.map((r) => ({
      project_title: sanitizePublicTitle(r.project_title),
      city: r.city,
      zip_code: r.zip_code,
      estimated_value: r.estimated_value !== null ? Number(r.estimated_value) : null,
      sqft: r.sqft !== null ? Number(r.sqft) : null,
      source: (r.source === "TDLR Pre-Permit" ? "TDLR Pre-Permit" : "City Building Permit") as PublicPreviewItem["source"],
      filed_date: r.filed_date.toISOString(),
    }));

    const commercialOnly = mapped.filter((m) => !RESIDENTIAL_TITLE_RE.test(m.project_title));
    return (commercialOnly.length >= limit ? commercialOnly : mapped).slice(0, limit);
  } catch (err) {
    console.error("City/trade preview unavailable", err instanceof Error ? err.message : err);
    return [];
  }
}
