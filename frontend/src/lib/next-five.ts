import { formatDate } from "./format";
import { ALERT_THRESHOLD, needsVerification, recordAge } from "./priority";
import { LeadProject, TRADE_LABELS } from "./validators";

export const NEXT_FIVE_LIMIT = 5;
export const NEXT_FIVE_RECORD_DAYS = 7;
export const NEXT_FIVE_CITIES = ["Dallas, TX", "Fort Worth, TX"] as const;

export function isNextFiveCandidate(lead: LeadProject, now: Date): boolean {
  const age = recordAge(lead.signal_date, now);
  return lead.status === "NEW"
    && lead.stage !== "NEW_COMMERCIAL_PERMIT"
    && !needsVerification(lead)
    && NEXT_FIVE_CITIES.some((city) => city === lead.jurisdiction)
    && lead.priority >= ALERT_THRESHOLD
    && age !== null && age < NEXT_FIVE_RECORD_DAYS;
}

/** Who is calling: the account's company name and its own introduction. */
export interface OpenerCompany {
  tenant_name: string;
  outreach_profile: string | null;
}

/**
 * Editable call opener built only from facts on the record (type, date, name,
 * size, address) plus the company's own words. It never adds capabilities,
 * names or claims the company didn't write.
 */
export function callOpener(lead: LeadProject, company?: OpenerCompany): string {
  const trades = lead.trades.map(({ trade }) => TRADE_LABELS[trade]).join(", ");
  const record = lead.stage === "EARLY_TDLR_REGISTRATION" ? "a Texas project registration" : "a building permit";
  const dated = lead.signal_date ? ` dated ${formatDate(lead.signal_date)}` : "";
  const named = lead.title !== lead.address ? ` for "${lead.title}"` : "";
  const size = lead.area_sqft ? ` (${Math.round(lead.area_sqft).toLocaleString("en-US")} sq ft)` : "";
  const intro = `Hi, this is [your name] with ${company?.tenant_name || "[your company]"}.`;
  const profile = company?.outreach_profile?.trim();
  return [
    intro,
    `I saw ${record}${dated}${named} at ${lead.address}${size}.`,
    profile,
    `Could you point me to whoever handles ${trades} quotes and let me know whether bids are still open or when you expect to take them?`,
  ].filter(Boolean).join(" ");
}
