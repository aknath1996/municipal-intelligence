import { dataSource } from "@/lib/api-client";
import { SAMPLE_DATA_LABEL } from "@/lib/mock-data";

export function SampleBanner() {
  if (dataSource !== "sample") return null;
  return (
    <p
      role="note"
      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
    >
      <span className="font-semibold">Demo mode.</span> {SAMPLE_DATA_LABEL}.
    </p>
  );
}
