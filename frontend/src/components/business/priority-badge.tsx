export function PriorityBadge({ score }: { score: number }) {
  return (
    <div
      className="flex shrink-0 flex-col items-center"
      role="img"
      aria-label={`Lead score ${score} out of 100`}
    >
      <span
        className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-base font-bold tabular-nums text-slate-900"
      >
        {score}
      </span>
      <span className="mt-1 text-[11px] font-medium uppercase tracking-wide text-slate-600">
        Score
      </span>
    </div>
  );
}
