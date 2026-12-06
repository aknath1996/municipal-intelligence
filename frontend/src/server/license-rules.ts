/**
 * Pure rules for matching a contractor license against TDLR's public license
 * list (data.texas.gov 7358-krk7). No I/O, so it is unit-tested directly.
 */
export const VERIFIABLE_LICENSE_TYPES = ["A/C Contractor", "Electrical Contractor"] as const;

export interface VerifiedLicense {
  number: string;
  type: string;
  business_name: string;
  expires_on: string | null;
}

export interface LicenseRow {
  license_number?: string;
  license_type?: string;
  business_name?: string;
  license_expiration_date_mmddccyy?: string;
}

export type LicenseMatch =
  | { ok: true; license: VerifiedLicense }
  | { ok: false; code: "LICENSE_NOT_FOUND" | "LICENSE_EXPIRED"; message: string };

/**
 * TDLR stores numbers without prefixes or padding ("2865"), while contractors
 * often write them as printed on the license ("TACLA00002865C", "ECL 2865").
 */
export function normalizeLicenseNumber(raw: string): string | null {
  const digits = raw.replace(/\D/g, "").replace(/^0+/, "");
  return digits.length >= 1 && digits.length <= 10 ? digits : null;
}

/** "02/06/2027" -> "2027-02-06"; null when unparseable. */
export function parseExpiration(raw: string | undefined): string | null {
  const m = raw?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1]}-${m[2]}` : null;
}

export function selectLicense(rows: LicenseRow[], today: string): LicenseMatch {
  const candidates = rows
    .filter((r) => (VERIFIABLE_LICENSE_TYPES as readonly string[]).includes(r.license_type ?? ""))
    .map((r) => ({
      number: (r.license_number ?? "").trim(),
      type: r.license_type as string,
      business_name: (r.business_name ?? "").trim(),
      expires_on: parseExpiration(r.license_expiration_date_mmddccyy),
    }));
  if (candidates.length === 0) {
    return {
      ok: false,
      code: "LICENSE_NOT_FOUND",
      message: "We couldn't find an A/C or Electrical Contractor license with that number in TDLR's public records.",
    };
  }
  const active = candidates.find((c) => c.expires_on === null || c.expires_on >= today);
  return active
    ? { ok: true, license: active }
    : { ok: false, code: "LICENSE_EXPIRED", message: "That TDLR license has expired." };
}
