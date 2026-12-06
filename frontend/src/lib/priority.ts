import { LeadProject, STAGE_LABELS, Trade, TRADE_LABELS } from "./validators";

/** Mirrors the backend's deterministic 1-100 priority (engine/permit_joiner.py). */
export const ALERT_THRESHOLD = 80;

export function priorityLabel(score: number): "Hot" | "Strong" | "Possible" | "Low" {
  if (score >= 90) return "Hot";
  if (score >= ALERT_THRESHOLD) return "Strong";
  if (score >= 65) return "Possible";
  return "Low";
}

/**
 * Dallas-only fallback when live measurements are unavailable. Measured
 * 2026-12-05 from 604 City of Dallas jobs (n = 197-279 per trade).
 */
export const TRADE_PERMIT_TIMING: Record<Trade, { median: number; p75: number }> = {
  ELECTRICAL_UPGRADE: { median: 17, p75: 42 },
  PLUMBING: { median: 22, p75: 47 },
  COMMERCIAL_HVAC: { median: 26, p75: 52 },
};

export const DFW_TIME_ZONE = "America/Chicago";

const dfwCalendar = new Intl.DateTimeFormat("en-US", {
  timeZone: DFW_TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
});

export function recordAge(iso: string | null, now: Date = new Date()): number | null {
  const difference = recordCalendarDaysFrom(iso, now);
  return difference !== null && difference <= 0 ? Math.abs(difference) : null;
}

/** Public filing dates are calendar dates stored in UTC; account events use the DFW calendar. */
export function recordCalendarDaysFrom(iso: string | null, event: Date): number | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = dfwCalendar.formatToParts(event);
  const part = (type: "year" | "month" | "day") => Number(parts.find((p) => p.type === type)?.value);
  const eventDate = Date.UTC(part("year"), part("month") - 1, part("day"));
  const record = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return (record - eventDate) / 86_400_000;
}

interface OutreachGuidance {
  action: "Call first" | "Research first" | "Verify first" | "Deprioritize";
  detail: string;
}

/**
 * Why the lead's own record needs checking first (backend engine/permit_status.py
 * CHECK_*, stored as projects.signal_check). Any check keeps the lead out of
 * Call first and My Next 5.
 */
function signalCheckGuidance(project: LeadProject): OutreachGuidance | undefined {
  const status = project.signal_status?.trim();
  switch (project.signal_check) {
    case "CLOSED":
      return { action: "Deprioritize", detail: `The source now lists this record as "${status}". No work is expected under it.` };
    case "INCOMPLETE":
      return { action: "Verify first", detail: `The city lists this building permit application as "${status}". Confirm the project is moving before you quote.` };
    case "CITY_HOLD":
      return { action: "Verify first", detail: "The city's permit description says not to issue or process it yet. Confirm the project is moving before you quote." };
    case "MISSING_STATUS":
      return { action: "Verify first", detail: "Our source does not show the current building permit status. Check the official city record before calling." };
    case "UNRECOGNIZED_STATUS":
      return { action: "Verify first", detail: `The source lists a status we don't recognize ("${status}"). Check the source before you quote.` };
    case "UNCONFIRMED":
      return { action: "Verify first", detail: "This record wasn't in the latest source data we checked, so its current status is unknown. Check the source before you quote." };
  }
  const nearby = project.trades.find((t) => t.same_parcel_permit);
  if (nearby?.same_parcel_permit) {
    const { permit_number, address } = nearby.same_parcel_permit;
    return {
      action: "Verify first",
      detail: `A ${TRADE_LABELS[nearby.trade]} permit (${permit_number}) was filed on the same parcel at ${address}. It may cover this job.`,
    };
  }
  return undefined;
}

export function needsVerification(project: LeadProject): boolean {
  return signalCheckGuidance(project) !== undefined;
}

function daysSince(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  return Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000));
}

export function outreachGuidance(project: LeadProject, age: number | null): OutreachGuidance {
  const check = signalCheckGuidance(project);
  if (check) return check;

  if (project.stage === "EARLY_TDLR_REGISTRATION") {
    return {
      action: "Research first",
      detail: "Find the GC and ask when they expect to take quotes. A state registration doesn't tell you when bidding starts.",
    };
  }

  if (project.stage === "NEW_COMMERCIAL_PERMIT") {
    return {
      action: "Verify first",
      detail: "Ask the project team if they still need your trade before spending time on a quote.",
    };
  }

  const timings = project.trades.flatMap(({ trade }) => {
    const timing = project.timing?.[trade] ?? (project.jurisdiction === "Dallas, TX" ? TRADE_PERMIT_TIMING[trade] : undefined);
    return timing ? [{ trade, ...timing }] : [];
  });
  const soonest = timings.sort((a, b) => a.median - b.median)[0];
  if (age === null || !soonest || timings.length !== project.trades.length) {
    return { action: "Verify first", detail: "Not enough timing data. Ask the GC if they are still taking quotes." };
  }

  const label = TRADE_LABELS[soonest.trade];
  if (age <= soonest.median) {
    return { action: "Call first", detail: `Still within typical ${label} permit timing (about ${soonest.median} days). Ask the GC if they need a quote.` };
  }
  if (age <= soonest.p75) {
    return { action: "Verify first", detail: `Past typical ${label} permit timing (about ${soonest.median} days). Confirm availability before quoting.` };
  }
  return { action: "Deprioritize", detail: `Past the usual ${label} permit range (${soonest.p75} days for 75% of past filings). Follow up if you can confirm there's still work.` };
}

export function leadSignalLabel(project: LeadProject): string {
  if (project.stage !== "MISSING_TRADE_PERMIT" || !project.trades.length) return STAGE_LABELS[project.stage];
  const trades = project.trades.map(({ trade }) =>
    trade === "COMMERCIAL_HVAC" ? TRADE_LABELS[trade] : TRADE_LABELS[trade].toLowerCase()
  );
  if (trades.length === 1) return `No matching ${trades[0]} permit found`;
  return `No matching ${trades.slice(0, -1).join(", ")} or ${trades[trades.length - 1]} permits found`;
}

/** Shown on a job for 3 days after it first reached this company. */
export function isNew(project: LeadProject, now: Date = new Date()): boolean {
  const days = daysSince(project.first_seen, now);
  return project.status === "NEW" && days !== null && days < 3;
}
