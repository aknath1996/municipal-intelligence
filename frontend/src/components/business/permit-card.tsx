'use client';

import { ExtractedProject, STAGE_LABELS, TRADE_LABELS, getConfidenceColor, formatCurrency, formatArea } from '@/lib/validators';
import { Badge } from '../ui/badge';
import { Card } from '../ui/card';
import Link from 'next/link';

interface PermitCardProps {
  permit: ExtractedProject;
}

export function PermitCard({ permit }: PermitCardProps) {
  return (
    <Card className="p-4 hover:shadow-md transition-shadow">
      <div className="space-y-3">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-semibold text-slate-900">{permit.project_title}</h3>
              <Badge className={getConfidenceColor(permit.confidence_score)}>
                {Math.round(permit.confidence_score * 100)}%
              </Badge>
            </div>
            <p className="text-sm text-slate-600 mt-1">{permit.site_address_or_intersection}</p>
          </div>
        </div>

        {/* Meta */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
          <div>
            <p className="text-slate-500 text-xs uppercase tracking-wide">ID</p>
            <p className="font-mono text-slate-900">{permit.case_or_permit_id}</p>
          </div>
          <div>
            <p className="text-slate-500 text-xs uppercase tracking-wide">Stage</p>
            <p className="text-slate-900">{STAGE_LABELS[permit.stage]}</p>
          </div>
          <div>
            <p className="text-slate-500 text-xs uppercase tracking-wide">Jurisdiction</p>
            <p className="text-slate-900">{permit.jurisdiction}</p>
          </div>
          <div>
            <p className="text-slate-500 text-xs uppercase tracking-wide">Valuation</p>
            <p className="text-slate-900">{formatCurrency(permit.estimated_valuation_usd)}</p>
          </div>
        </div>

        {/* Details Grid */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-sm border-t border-slate-200 pt-3">
          {permit.acreage && (
            <div>
              <p className="text-slate-500 text-xs uppercase tracking-wide">Acreage</p>
              <p className="text-slate-900">{formatArea(permit.acreage)}</p>
            </div>
          )}
          {permit.building_sqft && (
            <div>
              <p className="text-slate-500 text-xs uppercase tracking-wide">Square Feet</p>
              <p className="text-slate-900 font-mono">{permit.building_sqft.toLocaleString()}</p>
            </div>
          )}
          {permit.applicant_or_consultant && (
            <div>
              <p className="text-slate-500 text-xs uppercase tracking-wide">Applicant</p>
              <p className="text-slate-900 truncate">{permit.applicant_or_consultant}</p>
            </div>
          )}
        </div>

        {/* Trade Triggers */}
        <div className="space-y-2 border-t border-slate-200 pt-3">
          <p className="text-xs uppercase tracking-wide text-slate-500">Trade Triggers</p>
          <div className="flex flex-wrap gap-2">
            {permit.trade_triggers.map((trade) => (
              <Badge key={trade} className="bg-primary-100 text-primary-800">
                {TRADE_LABELS[trade] || trade}
              </Badge>
            ))}
          </div>
        </div>

        {/* Constraints */}
        {permit.hidden_constraints_and_notes && (
          <div className="space-y-2 border-t border-slate-200 pt-3 bg-amber-50 p-3 rounded">
            <p className="text-xs uppercase tracking-wide text-amber-900">Important Notes</p>
            <p className="text-sm text-amber-900">{permit.hidden_constraints_and_notes}</p>
          </div>
        )}

        {/* Source */}
        <div className="border-t border-slate-200 pt-3 flex items-center justify-between">
          <p className="text-xs text-slate-500">Pages: {permit.source_page_numbers.join(', ')}</p>
          <Link
            href={permit.source_url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary-600 hover:text-primary-700 text-sm font-medium"
          >
            View Source →
          </Link>
        </div>
      </div>
    </Card>
  );
}
