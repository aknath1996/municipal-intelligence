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

export const LEAD_STAGES = ["EARLY_TDLR_REGISTRATION", "MISSING_TRADE_PERMIT", "NEW_COMMERCIAL_PERMIT"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

export const STAGE_LABELS: Record<LeadStage, string> = {
  EARLY_TDLR_REGISTRATION: "Texas project registration found",
  MISSING_TRADE_PERMIT: "No matching trade permit found",
  NEW_COMMERCIAL_PERMIT: "Commercial building permit found",
};

export const STAGE_DESCRIPTIONS: Record<LeadStage, string> = {
  EARLY_TDLR_REGISTRATION:
    "We found a Texas Department of Licensing and Regulation (TDLR) registration, but no matching city building permit in the records we checked.",
  MISSING_TRADE_PERMIT:
    "We found a building permit but no matching permit for the trades listed below in the records we checked.",
  NEW_COMMERCIAL_PERMIT:
    "Our sources don't include separate HVAC, electrical or plumbing permits here.",
};

export const SOURCE_LABELS = {
  DALLAS_OPENDATA: "City of Dallas permit",
  TDLR_TABS: "TDLR state registration",
  CITY_OPEN_DATA: "City permit",
  APPRAISAL_DISTRICT: "County appraisal district permit record",
} as const;
export type PermitSource = keyof typeof SOURCE_LABELS;

/** "City of Fort Worth permit" for city open-data records; fixed labels otherwise. */
export function sourceLabel(source: PermitSource, jurisdiction: string): string {
  if (source !== "CITY_OPEN_DATA") return SOURCE_LABELS[source];
  const city = jurisdiction.split(",")[0].trim();
  return city ? `City of ${city} permit` : SOURCE_LABELS.CITY_OPEN_DATA;
}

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
  /** A permit for this trade filed on the same parcel under another address (Fort Worth). */
  same_parcel_permit: z.object({
    permit_number: z.string(),
    address: z.string(),
    filed_date: z.string().date(),
    source_url: z.string(),
  }).optional(),
});

/** Why the lead's own record needs checking first (backend engine/permit_status.py). */
export const SIGNAL_CHECKS = ["INCOMPLETE", "CITY_HOLD", "MISSING_STATUS", "UNRECOGNIZED_STATUS", "CLOSED", "UNCONFIRMED"] as const;

export const SIZE_BANDS = ["SMALL", "CORE", "LARGE", "MEGA"] as const;
export type SizeBand = (typeof SIZE_BANDS)[number];
export const SIZE_BAND_LABELS: Record<SizeBand, string> = {
  SMALL: "Under $100K",
  CORE: "$100K–$3M",
  LARGE: "$3M–$25M",
  MEGA: "$25M and up",
};

export const EvidenceSchema = z.object({
  filing_id: z.string(),
  source: z.enum(["DALLAS_OPENDATA", "TDLR_TABS", "CITY_OPEN_DATA", "APPRAISAL_DISTRICT"]),
  permit_number: z.string(),
  permit_type: z.string(),
  filed_date: z.string().nullable(),
  status: z.string().nullable(),
  description: z.string().nullable(),
  source_url: z.string(),
});

const SavedTradeFilingSchema = EvidenceSchema.pick({
  filing_id: true,
  permit_number: true,
  source_url: true,
}).extend({ trade: z.enum(TRADES), filed_date: z.string() });

export const TimingSchema = z.object({ median: z.number(), p75: z.number() });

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
  project_parties: z.array(z.object({
    role: z.enum(["owner", "design_firm", "permit_contractor", "permit_applicant"]),
    name: z.string().min(1),
    license: z.string().optional(),
    phone: z.string().optional(),
    website: z.string().optional(),
    estimating_email: z.string().optional(),
    estimating_phone: z.string().optional(),
    estimator_name: z.string().optional(),
    estimator_title: z.string().optional(),
    bid_portal_url: z.string().optional(),
    bid_desk_source: z.string().optional(),
    source_url: z.string(),
  })).optional(),
  planned_schedule: z.object({
    start_date: z.string().date().optional(),
    completion_date: z.string().date().optional(),
    source_url: z.string(),
  }).optional(),
  /**
   * A Texas registration that only shares the street address with a city-permit lead.
   * Nothing links the two records, so its details are shown separately and never as the lead's own.
   */
  address_registration: z.object({
    permit_number: z.string(),
    filed_date: z.string().nullable(),
    status: z.string().nullable(),
    project_name: z.string().nullable(),
    scope: z.string().nullable(),
    owner: z.string().optional(),
    design_firm: z.string().optional(),
    start_date: z.string().date().optional(),
    completion_date: z.string().date().optional(),
    source_url: z.string(),
  }).optional(),
  scope: z.string().nullable(),
  signal_date: z.string().nullable(),
  signal_source: EvidenceSchema.shape.source.nullable(),
  signal_source_url: z.string().nullable(),
  city_permit_lookup: z.object({
    url: z.string().url(),
    number: z.string().min(1),
    field: z.enum(["Record Number", "Permit Number"]),
  }).optional(),
  /** Status the source lists for the record behind the lead (null when the source has none). */
  signal_status: z.string().nullable(),
  signal_check: z.enum(SIGNAL_CHECKS).nullable(),
  /** Other live building permits at this address in the lead window (multi-tenant sites). */
  other_building_permits: z.number().int().min(0),
  /** Job size from the stated value, else area x $100/sq ft (backend size_band). */
  size_band: z.enum(SIZE_BANDS).nullable(),
  status: z.enum(LEAD_STATUSES),
  /** When this company last changed the job's status (absent for untouched jobs). */
  status_updated_at: z.string().nullable().optional(),
  /** Optional 1-line team call note; resurfaces in Follow up. */
  note: z.string().max(300).nullable().optional(),
  first_seen: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  trades: z.array(TradeLeadSchema).min(1),
  evidence: z.array(EvidenceSchema),
  saved_trade_filings: z.array(SavedTradeFilingSchema).optional(),
  /** Measured days to each trade's permit in this city; absent where too few jobs exist yet. */
  timing: z.record(z.enum(TRADES), TimingSchema).optional(),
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

/** "Later": hide a job from Today until this date (YYYY-MM-DD); null clears it. */
export const UpdateNoteSchema = z.object({
  project_id: z.string().min(1).max(300),
  note: z.string().trim().max(300).nullable(),
});

export const SnoozeSchema = z.object({
  project_id: z.string().min(1).max(300),
  until: z.string().date().nullable(),
});

export const LeadPageSchema = z.object({
  projects: z.array(LeadProjectSchema),
  total: z.number().int().min(0),
  /** True when the user is on the free tier and results are capped. */
  gated: z.boolean().optional(),
  /** Actual uncapped total shown in the upgrade prompt (only present when gated=true). */
  gated_total: z.number().int().min(0).optional(),
});

export const CoverageCitySchema = z.object({
  jurisdiction: z.string(),
  name: z.string(),
  /** false = the sources we use don't include separate trade permit records. */
  verifies_trade_permits: z.boolean(),
});

export const AccountSchema = z.object({
  tenant_id: z.string(),
  tenant_name: z.string(),
  trades: z.array(z.enum(TRADES)),
  /** Cities this company gets leads for; null = all covered cities. */
  cities: z.array(z.string()).nullable(),
  /** Cities MinLane currently covers (live in the pipeline). */
  coverage: z.array(CoverageCitySchema),
  min_priority: z.number().int(),
  plan_status: z.enum(["TRIALING", "ACTIVE", "FREE_WEEKLY", "PAST_DUE", "CANCELED"]),
  trial_ends_at: z.string().nullable(),
  has_access: z.boolean(),
  license: z
    .object({
      number: z.string(),
      type: z.string(),
      business_name: z.string(),
      expires_on: z.string().nullable(),
    })
    .nullable(),
  /** How the company introduces itself in call openers (written by the company). */
  outreach_profile: z.string().nullable(),
});

export const OUTREACH_PROFILE_MAX = 300;
export const OutreachProfileSchema = z.object({
  outreach_profile: z.string().trim().max(OUTREACH_PROFILE_MAX, `Keep it to ${OUTREACH_PROFILE_MAX} characters`),
});

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().transform((v) => (v ? v : undefined));

export const OnboardingSchema = z.object({
  company_name: z.string().trim().min(2, "Enter your company name").max(120),
  job_title: optionalText(80),
  trades: z.array(z.enum(TRADES)).min(1, "Pick at least one trade"),
  /** Omitted or empty = every covered city, including ones added later. */
  cities: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  zip_codes: z
    .array(z.string().regex(/^\d{5}$/, "ZIP codes must be 5 digits"))
    .max(200)
    .optional(),
  company_phone: optionalText(30),
  website: optionalText(200),
  license_number: optionalText(30),
  accept_terms: z.literal(true, { errorMap: () => ({ message: "Please accept the Terms of Service" }) }),
});

export const LicenseRequestSchema = z.object({
  license_number: z.string().trim().min(1).max(30),
});

export const UpdateTradesSchema = z.object({
  trades: z.array(z.enum(TRADES)).min(1, "Pick at least one trade"),
});

/** null = every covered city (including ones added later). */
export const ServiceAreaSchema = z.object({
  cities: z.array(z.string().trim().min(1).max(80)).min(1, "Pick at least one city").max(50).nullable(),
});

export const OUTREACH_FILTER_LABELS = {
  call: "Call first",
  research: "Research first",
  verify: "Verify first",
  deprioritize: "Deprioritize",
} as const;
export const OUTREACH_FILTERS = ["call", "research", "verify", "deprioritize"] as const;

export const LeadFiltersSchema = z.object({
  preset: z.literal("next5").optional(),
  outreach: z.enum(OUTREACH_FILTERS).optional(),
  view: z.enum(LEAD_VIEWS).optional(),
  q: z.string().trim().max(100).optional(),
  stage: z.enum(LEAD_STAGES).optional(),
  trade: z.enum(TRADES).optional(),
  city: z.string().trim().min(1).max(80).optional(),
  minPriority: z.coerce.number().int().min(0).max(100).optional(),
  minAreaSqft: z.coerce.number().int().min(1).max(10_000_000).optional(),
  sizeBand: z.enum(SIZE_BANDS).optional(),
  /** "hide": leave out jobs snoozed with Later (the Today page). */
  snoozed: z.literal("hide").optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

export type TradeLead = z.infer<typeof TradeLeadSchema>;
export type Evidence = z.infer<typeof EvidenceSchema>;
export type LeadProject = z.infer<typeof LeadProjectSchema>;
export type LeadPage = z.infer<typeof LeadPageSchema>;
export type Account = z.infer<typeof AccountSchema>;
export type CoverageCity = z.infer<typeof CoverageCitySchema>;
export type OnboardingInput = z.input<typeof OnboardingSchema>;
export type LeadFilters = z.infer<typeof LeadFiltersSchema>;
export type LeadCounts = z.infer<typeof LeadCountsSchema>;
