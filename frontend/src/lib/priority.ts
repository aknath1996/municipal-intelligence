import { LeadProject, LeadStage, Trade, TRADE_LABELS } from "./validators";

/** Mirrors the backend's deterministic 1-100 priority (engine/permit_joiner.py). */
export const ALERT_THRESHOLD = 80;

export function priorityLabel(score: number): "Hot" | "Strong" | "Possible" | "Low" {
  if (score >= 90) return "Hot";
  if (score >= ALERT_THRESHOLD) return "Strong";
  if (score >= 65) return "Possible";
  return "Low";
}

/**
 * Fallback when a city has too few jobs for its own measurement (the
 * pipeline stores per-city numbers in trade_permit_timing). Measured
 * 2026-12-05 from 604 City of Dallas jobs (n = 197-279 per trade).
 */
export const TRADE_PERMIT_TIMING: Record<Trade, { median: number; p75: number }> = {
  ELECTRICAL_UPGRADE: { median: 17, p75: 42 },
  PLUMBING: { median: 22, p75: 47 },
  COMMERCIAL_HVAC: { median: 26, p75: 52 },
};

export type WindowTone = "early" | "open" | "closing" | "late" | "unknown";

export interface BidWindow {
  day: number | null;
  tone: WindowTone;
  headline: string;
  detail: string;
  /** 0-1 position on the bar, relative to the 75th-percentile day. */
  progress: number | null;
}

function daysSince(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  return Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000));
}

/**
 * How much time is likely left to bid. Uses the open trade whose permit is
 * usually filed soonest, so the card never overstates the time remaining.
 */
export function bidWindow(project: LeadProject, now: Date = new Date()): BidWindow {
  const day = daysSince(project.signal_date, now);

  if (project.stage === "EARLY_TDLR_REGISTRATION") {
    return {
      day,
      tone: "early",
      headline: day === null ? "Earliest stage" : `Day ${day} · earliest stage`,
      detail: "Registered with the state; no city building permit yet.",
      progress: null,
    };
  }

  if (project.stage === "NEW_COMMERCIAL_PERMIT") {
    return {
      day,
      tone: "unknown",
      headline: day === null ? "New commercial permit" : `Day ${day} since building permit`,
      detail: "This city doesn't publish trade permits. Call to confirm your trade is still open.",
      progress: null,
    };
  }

  const soonest = [...project.trades]
    .map((t) => ({ trade: t.trade, ...(project.timing?.[t.trade] ?? TRADE_PERMIT_TIMING[t.trade]) }))
    .sort((a, b) => a.median - b.median)[0];
  if (day === null || !soonest) {
    return { day, tone: "open", headline: "Trade permit not filed", detail: "", progress: null };
  }

  const tone: WindowTone = day <= soonest.median ? "open" : day <= soonest.p75 ? "closing" : "late";
  const label = TRADE_LABELS[soonest.trade];
  const detail =
    tone === "open"
      ? `${label} permits are usually filed by day ${soonest.median}. Act now.`
      : tone === "closing"
        ? `Past the typical day ${soonest.median} for ${label.toLowerCase()}; most are filed by day ${soonest.p75}.`
        : `Past day ${soonest.p75}; a ${label.toLowerCase()} contractor may already be chosen.`;
  return {
    day,
    tone,
    headline: `Day ${day} since building permit`,
    detail,
    progress: Math.min(1, day / soonest.p75),
  };
}

const SIGNAL_VERB: Record<LeadStage, string> = {
  EARLY_TDLR_REGISTRATION: "Registered with TDLR",
  MISSING_TRADE_PERMIT: "Building permit filed",
  NEW_COMMERCIAL_PERMIT: "Building permit filed",
};

const SECOND_REASON: Record<LeadStage, (tradeCount: number) => string> = {
  EARLY_TDLR_REGISTRATION: () => "No city building permit yet",
  MISSING_TRADE_PERMIT: (n) => `No ${n === 1 ? "trade permit" : "trade permits"} filed since`,
  NEW_COMMERCIAL_PERMIT: () => "Trade permit status unknown",
};

/** Plain-language reasons shown on the card; every reason comes from a stored fact. */
export function whyItMatters(project: LeadProject, now: Date = new Date()): string[] {
  const reasons: string[] = [];
  const days = daysSince(project.signal_date, now);
  if (days !== null) {
    reasons.push(`${SIGNAL_VERB[project.stage]} ${days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} ago`}`);
  }
  reasons.push(SECOND_REASON[project.stage](project.trades.length));
  if ((project.value_usd ?? 0) >= 5_000_000) reasons.push("$5M+ project");
  else if (!project.value_usd && (project.area_sqft ?? 0) >= 25_000) reasons.push("25,000+ sq ft");
  return reasons;
}

/** Shown on a job for 3 days after it first reached this company. */
export function isNew(project: LeadProject, now: Date = new Date()): boolean {
  const days = daysSince(project.first_seen, now);
  return project.status === "NEW" && days !== null && days < 3;
}
