import "server-only";

export interface AccelaLookupResult {
  portal_family: string;
  portal_record_url: string | null;
  portal_status: string | null;
  licensed_contractor_name: string | null;
  licensed_contractor_role: string | null;
  licensed_contractor_license: string | null;
  applicant_company: string | null;
  signal_check: string | null; // "__CLEAR__" when verified live, or CHECK_*
  last_error: string | null;
}

const AGENCIES: Record<string, { agency: string; module: string }> = {
  "Fort Worth, TX": { agency: "CFW", module: "Development" },
  "Dallas, TX": { agency: "DALLASTX", module: "Building" },
};

const PLACEHOLDERS = new Set([
  "out to bid", "tbd", "to be determined", "none", "n/a", "na", "unknown", "owner", "self",
]);

const CLOSED_STATUSES = new Set([
  "void", "voided", "withdrawn", "cancelled", "canceled", "denied", "revoked",
  "closed - denied", "closed - withdrawn", "closed - cancelled", "closed - canceled",
  "finaled", "final", "completed", "expired", "closed", "closed - complete", "closed - expired",
  "permit expired", "pending co",
]);

const LIVE_STATUSES = new Set([
  "issued", "approved", "approved for issue", "plan review", "awaiting client reply", "pending",
  "inspection phase", "in review", "ready to issue", "awaiting payment",
  "payment due", "revisions required", "additional info required", "document received",
]);

const INCOMPLETE_STATUSES = new Set(["incomplete submittal", "application about to expire"]);

const COMPANY_HINT = /\b(?:LLC|L\.L\.C|LP|L\.P|INC|CORP|CO\.|COMPANY|CONSTRUCTION|BUILDERS|CONTRACTORS|CONTRACTING|GROUP|SERVICES|PARTNERS|ENTERPRISES|DEVELOPMENT|COMMERCIAL|DESIGN|ARCHITECTS|ENGINEERING|PROPERTIES|HOMES|MECHANICAL|ELECTRIC|ELECTRICAL|PLUMBING|HVAC|SOLUTIONS|SYSTEMS|HOLDINGS|MANAGEMENT|ASSOCIATES|STUDIO|LTD)\b/i;
const STREET_OR_ZIP = /^(?:\d+\s+\S|.*,\s*[A-Z]{2},?\s*\d{5}|\d{6,}\b)/;

// Shared in-process cooldown so rapid clicks never hammer Accela after a 429.
let rateLimitedUntil = 0;

function decodeHtml(raw: string): string {
  return raw
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function cleanText(raw: string): string {
  return decodeHtml(raw.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function nonPlaceholder(name: string | null): string | null {
  if (!name) return null;
  const norm = name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (!norm || PLACEHOLDERS.has(norm)) return null;
  return name;
}

export function classifyPortalStatus(status: string | null): string | null {
  const norm = (status ?? "").trim().toLowerCase();
  if (!norm) return null;
  if (CLOSED_STATUSES.has(norm)) return "CLOSED";
  if (INCOMPLETE_STATUSES.has(norm)) return "INCOMPLETE";
  if (LIVE_STATUSES.has(norm)) return "__CLEAR__";
  return "UNRECOGNIZED_STATUS";
}

function parseLicensedProfessional(html: string): {
  name: string | null;
  role: string | null;
  license: string | null;
} {
  const m = html.match(/id=['"]tbl_licensedps['"][^>]*>([\s\S]*?)<\/table>\s*<\/span>/i);
  if (!m) return { name: null, role: null, license: null };

  let cell = m[1].replace(/^\s*<tr[^>]*>\s*<td[^>]*class=['"]td_child_left['"][^>]*>[\s\S]*?<\/td>\s*<td[^>]*>/i, "");
  cell = cell.replace(/<\/td>\s*<\/tr>\s*$/i, "");

  const subIdx = cell.search(/<table\b/i);
  const headerHtml = subIdx >= 0 ? cell.slice(0, subIdx) : cell;
  const lastTableEnd = cell.toLowerCase().lastIndexOf("</table>");
  const tailSource = lastTableEnd >= 0 ? cell.slice(lastTableEnd + 8) : cell;

  const lines = headerHtml
    .split(/<br\s*\/?>/i)
    .map(cleanText)
    .filter(Boolean);

  const candidates: string[] = [];
  for (const line of lines) {
    if (STREET_OR_ZIP.test(line)) break;
    candidates.push(line);
  }

  let name: string | null = null;
  if (candidates.length >= 2) {
    name = candidates.slice(1).find((ln) => COMPANY_HINT.test(ln)) ?? candidates[1];
  } else if (candidates.length === 1 && COMPANY_HINT.test(candidates[0])) {
    name = candidates[0];
  }

  let role: string | null = null;
  let license: string | null = null;
  for (const part of tailSource.split(/<br\s*\/?>/i)) {
    const text = decodeHtml(part.replace(/<[^>]+>/g, "")).trim();
    const lm = text.match(/^(.+?)\s{2,}([A-Z0-9][A-Z0-9-]{2,})$/);
    if (lm) {
      role = lm[1].replace(/\s+/g, " ").trim();
      license = lm[2].trim();
      break;
    }
  }

  const cleanName = nonPlaceholder(name);
  return {
    name: cleanName,
    role: cleanName ? role : null,
    license: cleanName ? license : null,
  };
}

export function parseAccelaHtml(
  portalFamily: string,
  pageHtml: string,
  recordUrl: string
): AccelaLookupResult {
  const statusMatch = pageHtml.match(/id=["']ctl00_PlaceHolderMain_lblRecordStatus["'][^>]*>([^<]+)<\/span>/i);
  const portal_status = statusMatch ? cleanText(statusMatch[1]) : null;
  const lp = parseLicensedProfessional(pageHtml);
  const appMatch = pageHtml.match(/Applicant:[\s\S]*?<span[^>]+class=['"]contactinfo_businessname['"][^>]*>([^<]+)<\/span>/i);
  const applicant_company = nonPlaceholder(appMatch ? cleanText(appMatch[1]) : null);

  return {
    portal_family: portalFamily,
    portal_record_url: recordUrl,
    portal_status,
    licensed_contractor_name: lp.name,
    licensed_contractor_role: lp.role,
    licensed_contractor_license: lp.license,
    applicant_company,
    signal_check: classifyPortalStatus(portal_status),
    last_error: null,
  };
}

function cookieHeaderFrom(res: Response, existing: Map<string, string>): string {
  const rawList = typeof res.headers.getSetCookie === "function"
    ? res.headers.getSetCookie()
    : (res.headers.get("set-cookie") ? [res.headers.get("set-cookie")!] : []);
  for (const raw of rawList) {
    const pair = raw.split(";")[0]?.trim();
    const eq = pair?.indexOf("=") ?? -1;
    if (pair && eq > 0) existing.set(pair.slice(0, eq), pair.slice(eq + 1));
  }
  return [...existing.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}

export async function lookupAccelaPermit(
  jurisdiction: string,
  permitNumber: string
): Promise<AccelaLookupResult> {
  const spec = AGENCIES[jurisdiction];
  if (!spec) {
    return {
      portal_family: "UNSUPPORTED",
      portal_record_url: null,
      portal_status: null,
      licensed_contractor_name: null,
      licensed_contractor_role: null,
      licensed_contractor_license: null,
      applicant_company: null,
      signal_check: null,
      last_error: `On-demand portal lookup is not available for ${jurisdiction}.`,
    };
  }

  const portalFamily = `ACCELA_${spec.agency}`;
  if (Date.now() < rateLimitedUntil) {
    return {
      portal_family: portalFamily,
      portal_record_url: null,
      portal_status: null,
      licensed_contractor_name: null,
      licensed_contractor_role: null,
      licensed_contractor_license: null,
      applicant_company: null,
      signal_check: null,
      last_error: "City portal is temporarily rate-limiting requests. Try again in a minute.",
    };
  }

  const searchUrl = `https://aca-prod.accela.com/${spec.agency}/Cap/CapHome.aspx?module=${spec.module}&TabName=${spec.module}`;
  const cookies = new Map<string, string>();
  const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  const baseHeaders = {
    "User-Agent": ua,
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
  };

  try {
    const r1 = await fetch(searchUrl, { headers: { ...baseHeaders }, signal: AbortSignal.timeout(15_000) });
    if (r1.status === 429) {
      rateLimitedUntil = Date.now() + 60_000;
      throw new Error("City portal rate limit (429). Try again in a minute.");
    }
    if (!r1.ok) throw new Error(`City portal returned HTTP ${r1.status}`);
    const cookie1 = cookieHeaderFrom(r1, cookies);
    const html1 = await r1.text();

    const form = new URLSearchParams();
    for (const m of html1.matchAll(/<input\b([^>]+)>/gi)) {
      const attrs = m[1];
      const t = attrs.match(/type=["']([^"']+)["']/i)?.[1]?.toLowerCase();
      const n = attrs.match(/name=["']([^"']+)["']/i)?.[1];
      const v = attrs.match(/value=["']([^"']*)["']/i)?.[1] ?? "";
      if (n && t === "hidden") form.set(n, decodeHtml(v));
    }
    const sel = html1.match(/<select[^>]+name="([^"]*ddlSearchType[^"]*)"[^>]*>[\s\S]*?<option[^>]+selected[^>]+value="([^"]*)"/i);
    if (sel) form.set(sel[1], decodeHtml(sel[2]));
    form.set("ctl00$ScriptManager1", "ctl00$PlaceHolderMain$updatePanel|ctl00$PlaceHolderMain$btnNewSearch");
    form.set("__EVENTTARGET", "ctl00$PlaceHolderMain$btnNewSearch");
    form.set("__EVENTARGUMENT", "");
    form.set("__ASYNCPOST", "true");
    form.set("ctl00$PlaceHolderMain$generalSearchForm$txtGSPermitNumber", permitNumber.trim());

    const r2 = await fetch(r1.url, {
      method: "POST",
      headers: {
        ...baseHeaders,
        "Content-Type": "application/x-www-form-urlencoded",
        "X-Requested-With": "XMLHttpRequest",
        "X-MicrosoftAjax": "Delta=true",
        Referer: r1.url,
        ...(cookie1 ? { Cookie: cookie1 } : {}),
      },
      body: form.toString(),
      signal: AbortSignal.timeout(15_000),
    });
    if (r2.status === 429) {
      rateLimitedUntil = Date.now() + 60_000;
      throw new Error("City portal rate limit (429). Try again in a minute.");
    }
    if (!r2.ok) throw new Error(`City portal search returned HTTP ${r2.status}`);
    const cookie2 = cookieHeaderFrom(r2, cookies);
    const text2 = await r2.text();

    let detailUrl: string | null = null;
    const redir = text2.match(/pageRedirect\|\|([^|]+)\|/);
    if (redir) {
      const target = decodeURIComponent(redir[1]);
      if (target.includes("CapDetail.aspx")) detailUrl = new URL(target, r1.url).href;
    } else {
      for (const m of text2.matchAll(/href=["']([^"']*CapDetail\.aspx[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        if (cleanText(m[2]).toLowerCase() === permitNumber.trim().toLowerCase()) {
          detailUrl = new URL(decodeHtml(m[1]), r1.url).href;
          break;
        }
      }
    }

    if (!detailUrl) {
      return {
        portal_family: portalFamily,
        portal_record_url: null,
        portal_status: null,
        licensed_contractor_name: null,
        licensed_contractor_role: null,
        licensed_contractor_license: null,
        applicant_company: null,
        signal_check: null,
        last_error: "Permit number not found in public city search.",
      };
    }

    const r3 = await fetch(detailUrl, {
      headers: {
        ...baseHeaders,
        Referer: r1.url,
        ...(cookie2 ? { Cookie: cookie2 } : {}),
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (r3.status === 429) {
      rateLimitedUntil = Date.now() + 60_000;
      throw new Error("City portal rate limit (429). Try again in a minute.");
    }
    if (!r3.ok) throw new Error(`City permit page returned HTTP ${r3.status}`);

    return parseAccelaHtml(portalFamily, await r3.text(), r3.url);
  } catch (err) {
    return {
      portal_family: portalFamily,
      portal_record_url: null,
      portal_status: null,
      licensed_contractor_name: null,
      licensed_contractor_role: null,
      licensed_contractor_license: null,
      applicant_company: null,
      signal_check: null,
      last_error: err instanceof Error ? err.message : "Could not reach city portal.",
    };
  }
}
