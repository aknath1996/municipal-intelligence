import { LeadProject, LeadStage } from "./validators";

/** Mirrors the backend's deterministic 1-100 priority (engine/permit_joiner.py). */
export const ALERT_THRESHOLD = 80;

export function priorityLabel(score: number): "Hot" | "Strong" | "Possible" | "Low" {
  if (score >= 90) return "Hot";
  if (score >= ALERT_THRESHOLD) return "Strong";
  if (score >= 65) return "Possible";
  return "Low";
}

function daysSince(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  return Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 86_400_000));
}

const SIGNAL_VERB: Record<LeadStage, string> = {
  EARLY_TDLR_REGISTRATION: "Registered with TDLR",
  MISSING_TRADE_PERMIT: "Building permit filed",
};

/** Plain-language reasons shown on the card; every reason comes from a stored fact. */
export function whyItMatters(project: LeadProject, now: Date = new Date()): string[] {
  const reasons: string[] = [];
  const days = daysSince(project.signal_date, now);
  if (days !== null) {
    reasons.push(`${SIGNAL_VERB[project.stage]} ${days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} ago`}`);
  }
  reasons.push(
    project.stage === "EARLY_TDLR_REGISTRATION"
      ? "No city building permit yet"
      : `No ${project.trades.length === 1 ? "trade permit" : "trade permits"} filed since`
  );
  if ((project.value_usd ?? 0) >= 5_000_000) reasons.push("$5M+ project");
  return reasons;
}
