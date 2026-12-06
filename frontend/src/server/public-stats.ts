import "server-only";
import { pool } from "./db";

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
}

/** Covered cities with open-job counts (migration 0007, municipal_public_coverage()); [] if unavailable. */
export async function getPublicCoverage(): Promise<PublicCity[]> {
  try {
    const { rows } = await pool().query<{ jurisdiction: string; display_name: string; open_jobs: number }>(
      "SELECT jurisdiction, display_name, open_jobs FROM municipal_public_coverage() ORDER BY open_jobs DESC, display_name"
    );
    return rows.map((r) => ({ jurisdiction: r.jurisdiction, name: r.display_name, openJobs: r.open_jobs }));
  } catch (err) {
    console.error("Public coverage unavailable", err instanceof Error ? err.message : err);
    return [];
  }
}
