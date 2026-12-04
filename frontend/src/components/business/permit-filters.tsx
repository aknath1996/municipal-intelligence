'use client';

import { useState } from 'react';
import { Input } from '../ui/input';
import { Button } from '../ui/button';
import { TRADE_TRIGGERS, STAGE_LABELS } from '@/lib/validators';

interface PermitFiltersProps {
  onFilter: (filters: {
    jurisdiction?: string;
    trade?: string;
    stage?: string;
    minValuation?: number;
    minAcreage?: number;
  }) => void;
}

export function PermitFilters({ onFilter }: PermitFiltersProps) {
  const [expanded, setExpanded] = useState(false);
  const [jurisdiction, setJurisdiction] = useState('');
  const [trade, setTrade] = useState('');
  const [stage, setStage] = useState('');
  const [minValuation, setMinValuation] = useState('');
  const [minAcreage, setMinAcreage] = useState('');

  const handleApply = () => {
    onFilter({
      jurisdiction: jurisdiction || undefined,
      trade: trade || undefined,
      stage: stage || undefined,
      minValuation: minValuation ? parseFloat(minValuation) : undefined,
      minAcreage: minAcreage ? parseFloat(minAcreage) : undefined,
    });
  };

  const handleClear = () => {
    setJurisdiction('');
    setTrade('');
    setStage('');
    setMinValuation('');
    setMinAcreage('');
    onFilter({});
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-slate-900">Filters</h3>
        <button
          onClick={() => setExpanded(!expanded)}
          className="text-primary-600 hover:text-primary-700 text-sm font-medium"
        >
          {expanded ? 'Hide' : 'Show'} Filters
        </button>
      </div>

      {expanded && (
        <div className="bg-slate-50 p-4 rounded-lg space-y-4 border border-slate-200">
          <Input
            label="Jurisdiction"
            placeholder="e.g., Coppell, TX"
            value={jurisdiction}
            onChange={(e) => setJurisdiction(e.target.value)}
          />

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">
              Stage
            </label>
            <select
              value={stage}
              onChange={(e) => setStage(e.target.value)}
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus-visible:border-primary-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2"
            >
              <option value="">All Stages</option>
              {Object.entries(STAGE_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-700 mb-2">
              Trade Trigger
            </label>
            <select
              value={trade}
              onChange={(e) => setTrade(e.target.value)}
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus-visible:border-primary-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:ring-offset-2"
            >
              <option value="">All Triggers</option>
              {TRADE_TRIGGERS.map((trigger) => (
                <option key={trigger} value={trigger}>
                  {trigger}
                </option>
              ))}
            </select>
          </div>

          <Input
            label="Min Valuation (USD)"
            type="number"
            placeholder="e.g., 1000000"
            value={minValuation}
            onChange={(e) => setMinValuation(e.target.value)}
          />

          <Input
            label="Min Acreage"
            type="number"
            step="0.1"
            placeholder="e.g., 1.5"
            value={minAcreage}
            onChange={(e) => setMinAcreage(e.target.value)}
          />

          <div className="flex gap-2">
            <Button variant="primary" size="md" onClick={handleApply} className="flex-1">
              Apply Filters
            </Button>
            <Button variant="secondary" size="md" onClick={handleClear} className="flex-1">
              Clear
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
