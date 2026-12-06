import { DFW_TIME_ZONE } from "./priority";
import { LeadProject, TRADE_LABELS } from "./validators";

/** Jobs to work per day on Today: enough to make progress, small enough to finish. */
export const DAILY_CALL_GOAL = 5;
export const TODAY_RESEARCH_LIMIT = 3;
export const TODAY_FOLLOW_UP_LIMIT = 5;
/** Days without an update before a worked job comes back to Follow up. */
export const FOLLOW_UP_AFTER_DAYS = { CONTACTED: 3, BIDDING: 7 } as const;

const dfwDay = new Intl.DateTimeFormat("en-CA", { timeZone: DFW_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });

/** The DFW calendar date of an instant, as YYYY-MM-DD. */
export function dfwDate(at: Date): string {
  return dfwDay.format(at);
}

/** Whole DFW calendar days from `from` to `to`. */
export function dfwDaysBetween(from: Date, to: Date): number {
  return (Date.parse(dfwDate(to)) - Date.parse(dfwDate(from))) / 86_400_000;
}

/** "Later" hides a job until the next DFW calendar day. */
export function tomorrowDfw(now: Date = new Date()): string {
  const day = new Date(Date.parse(dfwDate(now)) + 86_400_000);
  return day.toISOString().slice(0, 10);
}

export interface FollowUp {
  lead: LeadProject;
  reason: string;
  /** Lower comes first: record changes before overdue check-ins. */
  rank: number;
}

/** Why a worked job needs attention today, or null if it can wait. */
export function followUpReason(lead: LeadProject, now: Date = new Date()): FollowUp | null {
  if (lead.signal_check === "CLOSED") return null;
  const update = lead.saved_trade_filings?.[0];
  if (lead.status === "SAVED" && update) {
    return {
      lead,
      rank: 0,
      reason: `A ${TRADE_LABELS[update.trade]} permit (${update.permit_number}) was filed after you saved this job. Check whether quotes are still open.`,
    };
  }
  if ((lead.status === "CONTACTED" || lead.status === "BIDDING") && lead.status_updated_at) {
    const days = dfwDaysBetween(new Date(lead.status_updated_at), now);
    const due = FOLLOW_UP_AFTER_DAYS[lead.status];
    if (days >= due) {
      return {
        lead,
        rank: 1,
        reason: lead.status === "CONTACTED"
          ? `You called ${days} days ago with no update since. Follow up.`
          : `You marked this Bidding ${days} days ago. Ask whether they've decided.`,
      };
    }
  }
  return null;
}

export function pickFollowUps(leads: LeadProject[], now: Date = new Date()): FollowUp[] {
  return leads
    .map((lead) => followUpReason(lead, now))
    .filter((f): f is FollowUp => f !== null)
    .sort((a, b) => a.rank - b.rank || (a.lead.status_updated_at ?? "").localeCompare(b.lead.status_updated_at ?? ""))
    .slice(0, TODAY_FOLLOW_UP_LIMIT);
}

/** Jobs whose status this company changed today (DFW), i.e. worked today. */
export function workedToday(leads: LeadProject[], now: Date = new Date()): number {
  const today = dfwDate(now);
  return new Set(
    leads.filter((l) => l.status_updated_at && dfwDate(new Date(l.status_updated_at)) === today).map((l) => l.project_id)
  ).size;
}
