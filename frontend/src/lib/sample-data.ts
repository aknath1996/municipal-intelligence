import { CoverageCity, LeadProject } from "./validators";

export const SAMPLE_COVERAGE: CoverageCity[] = [
  { jurisdiction: "Dallas, TX", name: "Dallas", verifies_trade_permits: true },
  { jurisdiction: "Fort Worth, TX", name: "Fort Worth", verifies_trade_permits: true },
  { jurisdiction: "Arlington, TX", name: "Arlington", verifies_trade_permits: false },
];

/**
 * SAMPLE DATA ONLY. Fictional leads used for the landing page and for running
 * the UI without a database (NEXT_PUBLIC_DATA_SOURCE=sample). Source URLs are
 * intentionally empty: there is no underlying public record.
 */
export const SAMPLE_DATA_LABEL = "Sample data: fictional leads for demo";

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();

export const SAMPLE_LEADS: LeadProject[] = [
  {
    project_id: "sample-1",
    title: "Sample Medical Clinic",
    address: "100 Example Pkwy",
    jurisdiction: "Dallas, TX",
    zip_code: "75201",
    stage: "EARLY_TDLR_REGISTRATION",
    priority: 96,
    value_usd: 4_800_000,
    area_sqft: 18_000,
    contractor: null,
    scope: "New two-story outpatient clinic with imaging suite and rooftop mechanical units.",
    signal_date: daysAgo(2),
    signal_source: "TDLR_TABS",
    signal_source_url: null,
    signal_status: null,
    signal_check: null,
    other_building_permits: 0,
    status: "NEW",
    first_seen: daysAgo(0),
    latitude: 32.7876,
    longitude: -96.7994,
    trades: [
      { lead_id: "sample-1:COMMERCIAL_HVAC", trade: "COMMERCIAL_HVAC", priority_score: 96, summary: "" },
      { lead_id: "sample-1:ELECTRICAL_UPGRADE", trade: "ELECTRICAL_UPGRADE", priority_score: 96, summary: "" },
      { lead_id: "sample-1:PLUMBING", trade: "PLUMBING", priority_score: 96, summary: "" },
    ],
    evidence: [
      {
        filing_id: "TDLR_TABS:SAMPLE-1",
        source: "TDLR_TABS",
        permit_number: "SAMPLE-TABS-1",
        permit_type: "TDLR TABS Registration - New Construction",
        filed_date: daysAgo(2),
        status: "Project Registered",
        description: "New two-story outpatient clinic with imaging suite and rooftop mechanical units.",
        source_url: "",
      },
    ],
  },
  {
    project_id: "sample-2",
    title: "Commercial Finish Out",
    address: "200 Sample St",
    jurisdiction: "Dallas, TX",
    zip_code: "75225",
    stage: "MISSING_TRADE_PERMIT",
    priority: 85,
    value_usd: 1_200_000,
    area_sqft: 9_500,
    contractor: "Example General Contractors LLC",
    scope: "Interior finish out for restaurant tenant.",
    signal_date: daysAgo(8),
    signal_source: "DALLAS_OPENDATA",
    signal_source_url: null,
    signal_status: null,
    signal_check: null,
    other_building_permits: 0,
    status: "NEW",
    first_seen: daysAgo(3),
    latitude: 32.8687,
    longitude: -96.7738,
    trades: [
      { lead_id: "sample-2:COMMERCIAL_HVAC", trade: "COMMERCIAL_HVAC", priority_score: 85, summary: "" },
      { lead_id: "sample-2:PLUMBING", trade: "PLUMBING", priority_score: 85, summary: "" },
    ],
    evidence: [
      {
        filing_id: "DALLAS_OPENDATA:SAMPLE-3",
        source: "DALLAS_OPENDATA",
        permit_number: "SAMPLE-3",
        permit_type: "Commercial Electrical Permit",
        filed_date: daysAgo(3),
        status: null,
        description: null,
        source_url: "",
      },
      {
        filing_id: "DALLAS_OPENDATA:SAMPLE-2",
        source: "DALLAS_OPENDATA",
        permit_number: "SAMPLE-2",
        permit_type: "Building (BU) Commercial  Finish Out",
        filed_date: daysAgo(8),
        status: null,
        description: "Interior finish out for restaurant tenant.",
        source_url: "",
      },
    ],
  },
  {
    project_id: "sample-3",
    title: "Sample Office Renovation",
    address: "300 Demo Blvd",
    jurisdiction: "Dallas, TX",
    zip_code: "75240",
    stage: "EARLY_TDLR_REGISTRATION",
    priority: 72,
    value_usd: 350_000,
    area_sqft: 4_200,
    contractor: null,
    scope: "Office suite renovation with new restrooms.",
    signal_date: daysAgo(20),
    signal_source: "TDLR_TABS",
    signal_source_url: null,
    signal_status: null,
    signal_check: null,
    other_building_permits: 0,
    status: "SAVED",
    first_seen: daysAgo(10),
    latitude: 32.9126,
    longitude: -96.7685,
    trades: [{ lead_id: "sample-3:PLUMBING", trade: "PLUMBING", priority_score: 72, summary: "" }],
    evidence: [
      {
        filing_id: "TDLR_TABS:SAMPLE-4",
        source: "TDLR_TABS",
        permit_number: "SAMPLE-TABS-4",
        permit_type: "TDLR TABS Registration - Renovation/Alteration",
        filed_date: daysAgo(20),
        status: "Review Pending",
        description: "Office suite renovation with new restrooms.",
        source_url: "",
      },
    ],
  },
];
