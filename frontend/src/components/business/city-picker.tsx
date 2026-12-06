"use client";

import { CoverageCity } from "@/lib/validators";

interface CityPickerProps {
  coverage: CoverageCity[];
  /** null = every covered city, including cities added later. */
  selected: string[] | null;
  onChange: (next: string[] | null) => void;
  disabled?: boolean;
}

const chip = (on: boolean) =>
  `rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 disabled:opacity-60 ${
    on ? "border-primary-600 bg-primary-600 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
  }`;

export function CityPicker({ coverage, selected, onChange, disabled }: CityPickerProps) {
  const toggle = (jurisdiction: string) => {
    if (selected === null) return onChange([jurisdiction]);
    const next = selected.includes(jurisdiction)
      ? selected.filter((c) => c !== jurisdiction)
      : [...selected, jurisdiction];
    onChange(next.length === 0 ? null : next);
  };

  return (
    <fieldset disabled={disabled}>
      <legend className="mb-2 text-sm font-medium text-slate-900">Where do you work?</legend>
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={selected === null} onClick={() => onChange(null)} className={chip(selected === null)}>
          All cities
        </button>
        {coverage.map((city) => {
          const on = selected?.includes(city.jurisdiction) ?? false;
          return (
            <button
              key={city.jurisdiction}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(city.jurisdiction)}
              className={chip(on)}
              title={city.verifies_trade_permits ? undefined : "Our sources don't include separate trade permits for this city"}
            >
              {city.name}
              {!city.verifies_trade_permits && <span aria-hidden>*</span>}
            </button>
          );
        })}
      </div>
      <p className="mt-1 text-xs text-slate-500">
        {selected === null
          ? "You'll also get new cities automatically as we add them."
          : "Only jobs in the cities you pick. Change this any time."}
        {coverage.some((c) => !c.verifies_trade_permits) &&
          " * Our data sources for these cities show commercial building permits but not separate HVAC, electrical or plumbing permits."}
      </p>
    </fieldset>
  );
}

/** "All cities" or "Dallas, Fort Worth" for display. */
export function cityListLabel(coverage: CoverageCity[], selected: string[] | null): string {
  if (selected === null) return "all cities";
  const names = coverage.filter((c) => selected.includes(c.jurisdiction)).map((c) => c.name);
  return names.length ? names.join(", ") : "all cities";
}
