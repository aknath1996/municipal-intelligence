"use client";

import { TRADE_LABELS, TRADES, Trade } from "@/lib/validators";

interface TradePickerProps {
  selected: Trade[];
  onChange: (next: Trade[]) => void;
  disabled?: boolean;
}

export function TradePicker({ selected, onChange, disabled }: TradePickerProps) {
  const toggle = (trade: Trade) =>
    onChange(selected.includes(trade) ? selected.filter((t) => t !== trade) : [...selected, trade]);

  return (
    <fieldset disabled={disabled}>
      <legend className="mb-2 text-sm font-medium text-slate-900">What do you bid on?</legend>
      <div className="flex flex-wrap gap-2">
        {TRADES.map((trade) => {
          const on = selected.includes(trade);
          return (
            <button
              key={trade}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(trade)}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 disabled:opacity-60 ${
                on
                  ? "border-primary-600 bg-primary-600 text-white"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {TRADE_LABELS[trade]}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
