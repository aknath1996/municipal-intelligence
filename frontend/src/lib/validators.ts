import { z } from "zod";

// Mirrors backend domain models (backend/src/municipal_intel/domain/models.py):
// a LeadProject is one address (Project) with its active TradeLeads and the
// permit/registration filings that prove them.

export const TRADES = ["COMMERCIAL_HVAC", "ELECTRICAL_UPGRADE", "PLUMBING"] as const;
export type Trade = (typeof TRADES)[number];

export const TRADE_LABELS: Record<Trade, string> = {
  COMMERCIAL_HVAC: "HVAC",
  ELECTRICAL_UPGRADE: "Electrical",
  PLUMBING: "Plumbing",
};

export const LEAD_STAGES = ["EARLY_TDLR_REGISTRATION", "MISSING_TRADE_PERMIT"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

export const STAGE_LABELS: Record<LeadStage, string> = {
  EARLY_TDLR_REGISTRATION: "Early: state registration",
  MISSING_TRADE_PERMIT: "Building permit, trade not filed",
};

export const STAGE_DESCRIPTIONS: Record<LeadStage, string> = {
  EARLY_TDLR_REGISTRATION:
    "Registered with the state (TDLR) but no city building permit yet: the earliest time to bid.",
  MISSING_TRADE_PERMIT:
    "City building permit is filed, but no permit for your trade yet: a contractor is likely still being chosen.",
};

export const SOURCE_LABELS = {
  DALLAS_OPENDATA: "City of Dallas permit",
  TDLR_TABS: "TDLR state registration",
} as const;

/** Per-company workflow status of a job. NEW = untouched (in the inbox). */
export const LEAD_STATUSES = ["NEW", "SAVED", "CONTACTED", "BIDDING", "WON", "LOST", "NOT_A_FIT"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: "New",
  SAVED: "Saved",
  CONTACTED: "Contacted",
  BIDDING: "Bidding",
  WON: "Won",
  LOST: "Lost",
  NOT_A_FIT: "Not a fit",
};

/** Inbox tabs; each maps to a set of statuses (see server/queries.ts). */
export const LEAD_VIEWS = ["inbox", "saved", "active", "closed", "dismissed"] as const;
export type LeadView = (typeof LEAD_VIEWS)[number];

export const VIEW_LABELS: Record<LeadView, string> = {
  inbox: "Inbox",
  saved: "Saved",
  active: "In progress",
  closed: "Closed",
  dismissed: "Not a fit",
};

export const VIEW_STATUSES: Record<LeadView, readonly LeadStatus[]> = {
  inbox: ["NEW"],
  saved: ["SAVED"],
  active: ["CONTACTED", "BIDDING"],
  closed: ["WON", "LOST"],
  dismissed: ["NOT_A_FIT"],
};

export const TradeLeadSchema = z.object({
  lead_id: z.string(),
  trade: z.enum(TRADES),
  priority_score: z.number().int().min(1).max(100),
  summary: z.string(),
});

export const EvidenceSchema = z.object({
  filing_id: z.string(),
  source: z.enum(["DALLAS_OPENDATA", "TDLR_TABS"]),
  permit_number: z.string(),
  permit_type: z.string(),
  filed_date: z.string().nullable(),
  status: z.string().nullable(),
  description: z.string().nullable(),
  source_url: z.string(),
});

export const LeadProjectSchema = z.object({
  project_id: z.string(),
  title: z.string(),
  address: z.string(),
  jurisdiction: z.string(),
  zip_code: z.string().nullable(),
  stage: z.enum(LEAD_STAGES),
  priority: z.number().int().min(1).max(100),
  value_usd: z.number().nullable(),
  area_sqft: z.number().nullable(),
  contractor: z.string().nullable(),
  scope: z.string().nullable(),
  signal_date: z.string().nullable(),
  status: z.enum(LEAD_STATUSES),
  first_seen: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  trades: z.array(TradeLeadSchema).min(1),
  evidence: z.array(EvidenceSchema),
});

export const LeadCountsSchema = z.object({
  inbox: z.number().int(),
  saved: z.number().int(),
  active: z.number().int(),
  closed: z.number().int(),
  dismissed: z.number().int(),
});

export const UpdateStatusSchema = z.object({
  project_id: z.string().min(1).max(300),
  status: z.enum(LEAD_STATUSES),
});

export const LeadPageSchema = z.object({
  projects: z.array(LeadProjectSchema),
  total: z.number().int().min(0),
});

export const AccountSchema = z.object({
  tenant_id: z.string(),
  tenant_name: z.string(),
  trades: z.array(z.enum(TRADES)),
  min_priority: z.number().int(),
});

export const UpdateTradesSchema = z.object({
  trades: z.array(z.enum(TRADES)).min(1, "Pick at least one trade"),
});

export const LeadFiltersSchema = z.object({
  view: z.enum(LEAD_VIEWS).optional(),
  q: z.string().trim().max(100).optional(),
  stage: z.enum(LEAD_STAGES).optional(),
  trade: z.enum(TRADES).optional(),
  minPriority: z.coerce.number().int().min(0).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export type TradeLead = z.infer<typeof TradeLeadSchema>;
export type Evidence = z.infer<typeof EvidenceSchema>;
export type LeadProject = z.infer<typeof LeadProjectSchema>;
export type LeadPage = z.infer<typeof LeadPageSchema>;
export type Account = z.infer<typeof AccountSchema>;
export type LeadFilters = z.infer<typeof LeadFiltersSchema>;
export type LeadCounts = z.infer<typeof LeadCountsSchema>;
