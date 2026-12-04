import { relevanceLabel } from "@/lib/relevance";

const TONE: Record<string, string> = {
  Hot: "bg-emerald-600 text-white",
  Strong: "bg-primary-600 text-white",
  Possible: "bg-slate-200 text-slate-800",
  Low: "bg-slate-100 text-slate-600",
};

/** Score is conveyed by number and word, never by color alone. */
export function RelevanceBadge({ score }: { score: number }) {
  const label = relevanceLabel(score);
  return (
    <div
      className="flex shrink-0 flex-col items-center"
      role="img"
      aria-label={`Relevance ${score} out of 10, ${label}`}
    >
      <span
        className={`flex h-11 w-11 items-center justify-center rounded-full text-lg font-bold tabular-nums ${TONE[label]}`}
      >
        {score}
      </span>
      <span className="mt-1 text-[11px] font-medium uppercase tracking-wide text-slate-600">
        {label}
      </span>
    </div>
  );
}
