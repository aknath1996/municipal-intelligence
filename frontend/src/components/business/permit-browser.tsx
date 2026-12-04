'use client';

import { useState } from 'react';
import { usePermits } from '@/lib/hooks';
import { PermitCard } from './permit-card';
import { PermitFilters } from './permit-filters';
import { Button } from '../ui/button';

interface FilterOptions {
  jurisdiction?: string;
  trade?: string;
  stage?: string;
  minValuation?: number;
  minAcreage?: number;
}

export function PermitBrowser() {
  const [filters, setFilters] = useState<FilterOptions>({});
  const [limit] = useState(10);
  const [offset, setOffset] = useState(0);

  const { data, isLoading, error } = usePermits({
    ...filters,
    limit,
    offset,
  });

  const handleFilter = (newFilters: FilterOptions) => {
    setFilters(newFilters);
    setOffset(0); // Reset to first page
  };

  const permits = data?.permits || [];
  const total = data?.total || 0;
  const hasMore = offset + limit < total;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">Commercial Permit Intelligence</h1>
        <p className="text-slate-600 mt-2">
          Real-time municipal permits, zoning cases, and development projects
        </p>
      </div>

      <PermitFilters onFilter={handleFilter} />

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4">
          <p className="text-red-800">Failed to load permits. Please try again.</p>
        </div>
      )}

      {isLoading ? (
        <div className="text-center py-12">
          <div className="inline-block">
            <svg className="h-8 w-8 animate-spin text-primary-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
          </div>
          <p className="text-slate-600 mt-4">Loading permits...</p>
        </div>
      ) : permits.length === 0 ? (
        <div className="text-center py-12 bg-slate-50 rounded-lg border border-slate-200">
          <svg className="h-12 w-12 text-slate-400 mx-auto mb-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          <p className="text-slate-600 text-lg">No permits found. Try adjusting your filters.</p>
        </div>
      ) : (
        <>
          <div className="text-sm text-slate-600">
            Showing {offset + 1} to {Math.min(offset + limit, total)} of {total} permits
          </div>

          <div className="grid gap-4">
            {permits.map((permit) => (
              <PermitCard key={permit.case_or_permit_id} permit={permit} />
            ))}
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-center gap-4 pt-6">
            <Button
              variant="secondary"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - limit))}
            >
              ← Previous
            </Button>

            <div className="text-sm text-slate-600">
              Page {Math.floor(offset / limit) + 1} of {Math.ceil(total / limit)}
            </div>

            <Button
              variant="secondary"
              disabled={!hasMore}
              onClick={() => setOffset(offset + limit)}
            >
              Next →
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
