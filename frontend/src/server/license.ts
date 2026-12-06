import "server-only";
import { ApiError } from "./identity";
import { LicenseRow, normalizeLicenseNumber, selectLicense, VerifiedLicense } from "./license-rules";

/**
 * Verifies a Texas contractor license against TDLR's public license list
 * (data.texas.gov dataset 7358-krk7, verified 2026-12-05). One HTTPS request per
 * check, identified by our User-Agent. The dataset's owner_name (personal data)
 * is never requested or stored.
 */
const DATASET_URL = "https://data.texas.gov/resource/7358-krk7.json";
const USER_AGENT = "MunicipalIntelligence/0.1 (+https://minlane.com; contact: admin@minlane.com)";

export async function verifyTdlrLicense(raw: string): Promise<VerifiedLicense> {
  const number = normalizeLicenseNumber(raw);
  if (!number) throw new ApiError(400, "INVALID_INPUT", "Enter the number shown on your TDLR license.");

  const params = new URLSearchParams({
    $select: "license_number,license_type,business_name,license_expiration_date_mmddccyy",
    $where: `license_number = '${number}'`,
    $limit: "20",
  });
  let rows: LicenseRow[];
  try {
    const res = await fetch(`${DATASET_URL}?${params}`, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body: unknown = await res.json();
    rows = Array.isArray(body) ? (body as LicenseRow[]) : [];
  } catch {
    throw new ApiError(503, "LICENSE_CHECK_UNAVAILABLE", "The state license lookup is unavailable. Try again later.");
  }

  const match = selectLicense(rows, new Date().toISOString().slice(0, 10));
  if (!match.ok) throw new ApiError(match.code === "LICENSE_EXPIRED" ? 422 : 404, match.code, match.message);
  return match.license;
}
