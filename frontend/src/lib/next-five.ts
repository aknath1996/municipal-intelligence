import { ALERT_THRESHOLD, isIncompleteApplication, recordAge } from "./priority";
import { LeadProject, TRADE_LABELS } from "./validators";

export const NEXT_FIVE_LIMIT = 5;
export const NEXT_FIVE_RECORD_DAYS = 7;
export const NEXT_FIVE_CITIES = ["Dallas, TX", "Fort Worth, TX"] as const;

export function isNextFiveCandidate(lead: LeadProject, now: Date): boolean {
  const age = recordAge(lead.signal_date, now);
  return lead.status === "NEW"
    && lead.stage !== "NEW_COMMERCIAL_PERMIT"
    && !isIncompleteApplication(lead.signal_status)
    && NEXT_FIVE_CITIES.some((city) => city === lead.jurisdiction)
    && lead.priority >= ALERT_THRESHOLD
    && age !== null && age < NEXT_FIVE_RECORD_DAYS;
}

export function callOpener(lead: LeadProject): string {
  const trades = lead.trades.map(({ trade }) => TRADE_LABELS[trade]).join(", ");
  const record = lead.stage === "EARLY_TDLR_REGISTRATION" ? "a Texas project registration" : "a building permit";
  return `Hi, I saw ${record} for ${lead.address}. Could you point me to whoever handles ${trades} quotes and let me know whether bids are still open or when you expect to take them?`;
}
