import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ALERT_THRESHOLD, isNew, leadSignalLabel, outreachGuidance, priorityLabel, recordAge } from "./priority";
import { filterSampleLeads, SampleGateway } from "./api-client";
import { callOpener } from "./next-five";
import { followUpReason, pickFollowUps, tomorrowDfw, workedToday } from "./today";
import { SAMPLE_LEADS } from "./sample-data";
import { LeadFiltersSchema, LeadProject, LeadProjectSchema, OnboardingSchema, sourceLabel } from "./validators";
import { normalizeLicenseNumber, selectLicense } from "../server/license-rules";
import {
  assembleProject,
  cleanAddress,
  cleanDallasDescription,
  cleanPermitType,
  normalizeCaps,
  FilingRow,
  likePattern,
  MAX_EVIDENCE_PER_PROJECT,
  ProjectRow,
} from "../server/lead-shape";

const NOW = new Date("2026-12-05T12:00:00Z");

const row = (over: Partial<ProjectRow> = {}): ProjectRow => ({
  project_id: "dallas_tx:100 main st",
  canonical_address: "100 MAIN ST",
  jurisdiction: "Dallas, TX",
  zip_code: "75201",
  latest_valuation_usd: 500_000,
  latest_area_sqft: 2_000,
  contractor_raw: null,
  building_permit_filed_date: new Date("2026-11-27T00:00:00Z"),
  signal_filing_id: null,
  signal_check: null,
  other_building_permits: 0,
  size_band: "CORE",
  priority: 85,
  stage: "MISSING_TRADE_PERMIT",
  status: null,
  status_updated_at: null,
  first_seen: null,
  latitude: null,
  longitude: null,
  trades: [
    { lead_id: "x:PLUMBING", trade: "PLUMBING", priority_score: 85, summary: "" },
    { lead_id: "x:COMMERCIAL_HVAC", trade: "COMMERCIAL_HVAC", priority_score: 85, summary: "" },
  ],
  ...over,
});

const filing = (over: Partial<FilingRow>): FilingRow => ({
  filing_id: "f",
  project_id: "dallas_tx:100 main st",
  source: "DALLAS_OPENDATA",
  external_permit_number: "1",
  permit_type_raw: "Commercial Mechanical Permit",
  is_building_permit: false,
  trade: null,
  status: null,
  filed_date: new Date("2026-11-01T00:00:00Z"),
  work_description: null,
  project_name: null,
  source_url: "https://www.dallasopendata.com/Services/Building-Permits/e7gq-4sah",
  contractor_raw: null,
  tdlr_parties: null,
  tdlr_schedule: null,
  ...over,
});

describe("assembleProject", () => {
  const early = row({ stage: "EARLY_TDLR_REGISTRATION", building_permit_filed_date: null });

  it("provides the official Dallas search and the number from the lead's exact permit", () => {
    const permit = filing({
      filing_id: "building", is_building_permit: true, external_permit_number: "COM-ALT-ADD-26-002077",
    });
    const project = row({ signal_filing_id: permit.filing_id });
    const lead = assembleProject(project, [
      { ...permit, filing_id: "other", external_permit_number: "COM-ALT-ADD-26-002175", filed_date: new Date("2026-11-30") },
      permit,
    ]);
    assert.deepEqual(LeadProjectSchema.parse(lead).city_permit_lookup, {
      url: "https://aca-prod.accela.com/DALLASTX/Cap/CapHome.aspx?module=Building&TabName=Building",
      number: "COM-ALT-ADD-26-002077",
      field: "Record Number",
    });
  });

  it("omits the search when the exact city building permit cannot be identified", () => {
    const permit = filing({ is_building_permit: true, filed_date: row().building_permit_filed_date });
    const project = row({ signal_filing_id: permit.filing_id });
    for (const [leadRow, leadFilings] of [
      [{ ...early, signal_filing_id: permit.filing_id }, [permit]],
      [project, [{ ...permit, filing_id: "other" }]],
      [project, [{ ...permit, is_building_permit: false }]],
      [project, [{ ...permit, source: "APPRAISAL_DISTRICT" }]],
      [project, [{ ...permit, external_permit_number: " " }]],
      [{ ...project, jurisdiction: "Arlington, TX" }, [{ ...permit, source: "CITY_OPEN_DATA" }]],
    ] satisfies [ProjectRow, FilingRow[]][]) {
      assert.equal(assembleProject(leadRow, leadFilings).city_permit_lookup, undefined);
    }
  });

  it("keeps planned dates separate from the registration date and ties them to their registration", () => {
    const registration = filing({
      source: "TDLR_TABS",
      tdlr_schedule: { start_date: "2026-12-01", completion_date: "2029-05-31" },
      source_url: "https://example.com/registration",
    });
    const lead = assembleProject(early, [registration]);
    assert.deepEqual(lead.planned_schedule, {
      start_date: "2026-12-01",
      completion_date: "2029-05-31",
      source_url: registration.source_url,
    });
    assert.equal(lead.signal_date, registration.filed_date?.toISOString());
    assert.equal(LeadProjectSchema.safeParse(lead).success, true);
    assert.equal(assembleProject(early, [{ ...registration, tdlr_schedule: {} }]).planned_schedule, undefined);
  });
  it("ties each company role to its source and doesn't treat a trade contractor as the builder", () => {
    const registration = filing({
      source: "TDLR_TABS", filing_id: "registration",
      tdlr_parties: { owner: "Example Health Resources", design_firm: "Example Design Inc." },
      source_url: "https://example.com/registration",
    });
    const building = filing({
      filing_id: "building", is_building_permit: true, filed_date: row().building_permit_filed_date,
      contractor_raw: "Example Builders LLC", source_url: "https://example.com/building",
    });
    const trade = filing({ filing_id: "trade", contractor_raw: "Example Electrical LLC" });
    assert.deepEqual(assembleProject(early, [registration]).project_parties, [
      { role: "design_firm", name: "Example Design Inc.", source_url: registration.source_url },
      { role: "owner", name: "Example Health Resources", source_url: registration.source_url },
    ]);
    const lead = assembleProject(row(), [trade, building]);
    assert.deepEqual(lead.project_parties, [
      { role: "permit_contractor", name: "Example Builders LLC", source_url: building.source_url },
    ]);
    // Hydrated applicant is shown separately when distinct, and deduplicated when it matches the contractor.
    const hydratedSame = { ...building, hydrated_license: "RB012595", hydrated_applicant: "Example Builders, LLC." };
    assert.deepEqual(assembleProject(row(), [hydratedSame]).project_parties, [
      { role: "permit_contractor", name: "Example Builders LLC", license: "RB012595", source_url: building.source_url },
    ]);
    const hydratedDistinct = { ...building, hydrated_applicant: "Permit Expediters Inc." };
    assert.deepEqual(assembleProject(row(), [hydratedDistinct]).project_parties, [
      { role: "permit_contractor", name: "Example Builders LLC", source_url: building.source_url },
      { role: "permit_applicant", name: "Permit Expediters Inc.", source_url: building.source_url },
    ]);
    assert.equal(lead.contractor, "Example Builders LLC");
    assert.equal(LeadProjectSchema.safeParse(lead).success, true);
    const tradeOnly = assembleProject(row({ contractor_raw: "Example Electrical LLC" }), [trade]);
    assert.equal(tradeOnly.project_parties, undefined);
    assert.equal(tradeOnly.contractor, null);
  });
  it("never presents a same-address registration as the city permit's project (9401 Hemphill)", () => {
    const fortWorth = row({
      jurisdiction: "Fort Worth, TX",
      building_permit_filed_date: new Date("2026-11-30T00:00:00Z"),
      signal_filing_id: "live",
      signal_check: "INCOMPLETE",
    });
    const live = filing({
      filing_id: "live", source: "CITY_OPEN_DATA", is_building_permit: true, external_permit_number: "PB26-15661",
      permit_type_raw: "Commercial Building Permit", status: "Incomplete Submittal",
      filed_date: new Date("2026-11-30T00:00:00Z"), work_description: "Remodel · Storage · Warehouse",
      source_url: "https://data.fortworthtexas.gov/",
    });
    const voided = { ...live, filing_id: "void", external_permit_number: "PB26-14579", status: "Void", contractor_raw: "Void Builder LLC" };
    const registration = filing({
      filing_id: "tabs", source: "TDLR_TABS", external_permit_number: "TABS2027004574", status: "Project Registered",
      filed_date: new Date("2026-10-28T00:00:00Z"), project_name: "TI FWS B10",
      work_description: "Install 15 new dock pits and levelers",
      tdlr_parties: { owner: "Example Owner LLC", design_firm: "Example Design LP" },
      tdlr_schedule: { start_date: "2026-10-30", completion_date: "2027-06-01" },
      source_url: "https://www.tdlr.texas.gov/TABS/Search/Project/TABS2027004574",
    });
    const lead = assembleProject(fortWorth, [registration, { ...voided, filed_date: live.filed_date }, live]);

    assert.equal(lead.title, "Remodel · Storage · Warehouse");
    assert.deepEqual(lead.city_permit_lookup, {
      url: "https://aca-prod.accela.com/CFW/Cap/CapHome.aspx?module=Development&TabName=Development",
      number: "PB26-15661",
      field: "Permit Number",
    });
    assert.equal(lead.scope, null);
    assert.equal(lead.signal_status, "Incomplete Submittal");
    assert.equal(lead.contractor, null);
    assert.equal(lead.project_parties, undefined);
    assert.equal(lead.planned_schedule, undefined);
    assert.deepEqual(lead.address_registration, {
      permit_number: "TABS2027004574",
      filed_date: "2026-10-28T00:00:00.000Z",
      status: "Project Registered",
      project_name: "TI FWS B10",
      scope: "Install 15 new dock pits and levelers",
      owner: "Example Owner LLC",
      design_firm: "Example Design LP",
      start_date: "2026-10-30",
      completion_date: "2027-06-01",
      source_url: registration.source_url,
    });
    assert.equal(LeadProjectSchema.safeParse(lead).success, true);

    const guidance = outreachGuidance({ ...lead, timing: { COMMERCIAL_HVAC: { median: 72, p75: 86 }, PLUMBING: { median: 46, p75: 70 } } }, 6);
    assert.equal(guidance.action, "Verify first");
    assert.match(guidance.detail, /"Incomplete Submittal"/);
  });
  it("titles Dallas jobs by the applicant's description without staff routing or hold notes", () => {
    const dallas = (description: string) => assembleProject(row({
      signal_filing_id: "b",
      signal_check: /do not issue/i.test(description) ? "CITY_HOLD" : null,
    }), [
      filing({
        filing_id: "b", is_building_permit: true, permit_type_raw: "Commercial New Construction Permit",
        filed_date: row().building_permit_filed_date, work_description: description,
        status: /do not issue/i.test(description) ? "Hold note in city record" : null,
      }),
    ]);
    const held = dallas("DO NOT ISSUE THIS PERMIT - SEE DANIEL - QTEAM MEETING 12.03.26 (ALL DAY)- The scope of this project includes a new office. Two floors.");
    assert.equal(held.title, "The scope of this project includes a new office");
    assert.equal(held.scope, "The scope of this project includes a new office. Two floors.");
    assert.doesNotMatch(`${held.title} ${held.scope}`, /DANIEL|QTEAM|DO NOT/);
    assert.equal(outreachGuidance(held, 1).action, "Verify first");

    assert.equal(dallas("QTEAM 2250 Connector Drive. A project with 11 apartment buildings.").title,
      "2250 Connector Drive. A project with 11 apartment buildings");
    assert.equal(dallas("ZO BC-EXPEDITE Proposed exterior alterations").title, "Proposed exterior alterations");
    assert.equal(dallas("Standard Review: ATTN: A STAFF MEMBER, new construction of retail").title, "New construction of retail");
    const long = dallas(`MCR ${"Interior renovation of existing space ".repeat(5)}`);
    assert.ok(long.title.length <= 101 && long.title.endsWith("…"), long.title);
    assert.equal(dallas("QTEAM MEETING 3.10.2026").title, "Commercial New Construction");
  });
  it("follows the backend's check on the lead's own record before any timing rule", () => {
    const lead = assembleProject(row({ signal_filing_id: "b" }), [
      filing({ filing_id: "b", is_building_permit: true, filed_date: row().building_permit_filed_date, status: "Void" }),
    ]);
    const timed = { ...lead, timing: { COMMERCIAL_HVAC: { median: 72, p75: 86 }, PLUMBING: { median: 46, p75: 70 } } };
    assert.equal(outreachGuidance(timed, 1).action, "Call first");
    const missingStatus = outreachGuidance({ ...timed, signal_status: null, signal_check: "MISSING_STATUS" }, 1);
    assert.equal(missingStatus.action, "Verify first");
    assert.match(missingStatus.detail, /Check the official city record before calling/);
    assert.equal(outreachGuidance({ ...timed, signal_check: "CLOSED" }, 1).action, "Deprioritize");
    assert.match(outreachGuidance({ ...timed, signal_check: "CLOSED" }, 1).detail, /"Void"/);
    assert.equal(outreachGuidance({ ...timed, signal_check: "UNCONFIRMED" }, 1).action, "Verify first");
    assert.match(outreachGuidance({ ...timed, signal_check: "UNRECOGNIZED_STATUS" }, 1).detail, /don't recognize/);

    const parcel = assembleProject(row({
      signal_filing_id: "b",
      other_building_permits: 2,
      trades: [{
        lead_id: "x:COMMERCIAL_HVAC", trade: "COMMERCIAL_HVAC", priority_score: 90, summary: "",
        same_parcel_permit: { permit_number: "PM26-1", address: "3280 N SYLVANIA AVE", filed_date: "2026-12-01", source_url: "https://data.fortworthtexas.gov/" },
      }, { lead_id: "x:PLUMBING", trade: "PLUMBING", priority_score: 90, summary: "", same_parcel_permit: null }],
    }), []);
    assert.equal(LeadProjectSchema.safeParse(parcel).success, true);
    assert.equal(parcel.other_building_permits, 2);
    assert.equal(parcel.trades[1].same_parcel_permit, undefined);
    const guidance = outreachGuidance({ ...parcel, timing: timed.timing }, 1);
    assert.equal(guidance.action, "Verify first");
    assert.match(guidance.detail, /HVAC permit \(PM26-1\) was filed on the same parcel at 3280 N SYLVANIA AVE/);
  });
  it("uses the TDLR project name for the headline of a registration lead", () => {
    const lead = assembleProject(early, [
      filing({ filing_id: "t", source: "TDLR_TABS", project_name: "Casa Linda Animal Hospital", work_description: "Interior renovation" }),
    ]);
    assert.equal(lead.title, "Casa Linda Animal Hospital");
    assert.equal(lead.scope, "Interior renovation");
    assert.equal(lead.address_registration, undefined);
  });
  it("passes through hydrated bid-desk and estimator fields on GC and TDLR design firm parties", () => {
    const gcLead = assembleProject(row({ signal_filing_id: "b" }), [
      filing({
        filing_id: "b",
        is_building_permit: true,
        contractor_raw: "Acme General Contractors",
        hydrated_contractor_phone: "(214) 555-0100",
        hydrated_contractor_estimating_email: "bids@acmegc.com",
        hydrated_contractor_estimating_phone: "(214) 555-0199",
        hydrated_contractor_estimator_name: "Sarah Lee",
        hydrated_contractor_estimator_title: "Chief Estimator",
        hydrated_contractor_bid_portal_url: "https://acmegc.com/subcontractors",
        hydrated_contractor_bid_desk_source: "website+hunter",
      }),
    ]);
    assert.equal(LeadProjectSchema.safeParse(gcLead).success, true);
    assert.equal(gcLead.project_parties?.[0]?.estimating_email, "bids@acmegc.com");
    assert.equal(gcLead.project_parties?.[0]?.estimator_name, "Sarah Lee");
    assert.equal(gcLead.project_parties?.[0]?.bid_portal_url, "https://acmegc.com/subcontractors");

    const tdlrLead = assembleProject(early, [
      filing({
        filing_id: "t",
        source: "TDLR_TABS",
        tdlr_parties: { design_firm: "Studio Arc Architecture" },
        hydrated_design_firm_phone: "(972) 555-0111",
        hydrated_design_firm_estimating_email: "precon@studioarc.com",
      }),
    ]);
    assert.equal(LeadProjectSchema.safeParse(tdlrLead).success, true);
    assert.equal(tdlrLead.project_parties?.[0]?.role, "design_firm");
    assert.equal(tdlrLead.project_parties?.[0]?.phone, "(972) 555-0111");
    assert.equal(tdlrLead.project_parties?.[0]?.estimating_email, "precon@studioarc.com");
  });
  it("shows the most recent matching trade record dated after the lead was saved", () => {
    const saved = row({ status: "SAVED", status_updated_at: new Date("2026-12-04T04:00:00Z") });
    const filings = [
      filing({ filing_id: "same-day", trade: "PLUMBING", filed_date: new Date("2026-12-03T00:00:00Z") }),
      filing({ filing_id: "matching", trade: "PLUMBING", filed_date: new Date("2026-12-04T00:00:00Z") }),
      filing({ filing_id: "newest", trade: "PLUMBING", filed_date: new Date("2026-12-05T00:00:00Z") }),
      filing({ filing_id: "different-trade", trade: "ELECTRICAL_UPGRADE", filed_date: new Date("2026-12-05T00:00:00Z") }),
      filing({ filing_id: "future", trade: "COMMERCIAL_HVAC", filed_date: new Date("2026-12-06T00:00:00Z") }),
      filing({ filing_id: "building", trade: "COMMERCIAL_HVAC", is_building_permit: true, filed_date: new Date("2026-12-05T00:00:00Z") }),
    ];
    assert.deepEqual(assembleProject(saved, filings, NOW).saved_trade_filings?.map((f) => f.filing_id), ["newest"]);
    assert.equal(assembleProject(saved, [filings[0]], NOW).saved_trade_filings, undefined);
    assert.equal(assembleProject({ ...saved, status: "CONTACTED" }, filings, NOW).saved_trade_filings, undefined);
  });
  it("prefers the building permit's own title and keeps a same-address registration separate", () => {
    const lead = assembleProject(row(), [
      filing({ filing_id: "b", is_building_permit: true, permit_type_raw: "Building (BU) Commercial  Finish Out", filed_date: row().building_permit_filed_date }),
      filing({ filing_id: "t", source: "TDLR_TABS", project_name: "Casa Linda Animal Hospital", work_description: "Interior renovation" }),
    ]);
    assert.equal(lead.title, "Commercial Finish Out");
    assert.equal(lead.scope, null);
    assert.equal(lead.address_registration?.project_name, "Casa Linda Animal Hospital");
  });

  it("falls back to the cleaned building permit type, then the address", () => {
    const withPermit = assembleProject(row(), [
      filing({ filing_id: "b", is_building_permit: true, permit_type_raw: "Building (BU) Commercial  Finish Out", filed_date: row().building_permit_filed_date }),
    ]);
    assert.equal(withPermit.title, "Commercial Finish Out");
    assert.equal(assembleProject(row(), []).title, "100 MAIN ST");
  });

  it("titles city open-data jobs by their description and labels the city's record", () => {
    const fw = assembleProject(row({ jurisdiction: "Fort Worth, TX", signal_filing_id: "b" }), [
      filing({
        filing_id: "b",
        source: "CITY_OPEN_DATA",
        is_building_permit: true,
        permit_type_raw: "Commercial Building Permit",
        work_description: "Remodel · Office · Medical Office or Clinic",
      }),
    ]);
    assert.equal(fw.title, "Remodel · Office · Medical Office or Clinic");
    assert.equal(fw.scope, null);
    assert.equal(sourceLabel(fw.evidence[0].source, fw.jurisdiction), "City of Fort Worth permit");
    assert.equal(sourceLabel("DALLAS_OPENDATA", "Dallas, TX"), "City of Dallas permit");
  });

  it("pairs early leads with the registration date and source, not the newest city record", () => {
    const early = assembleProject(row({ stage: "EARLY_TDLR_REGISTRATION", building_permit_filed_date: null }), [
      filing({ filing_id: "t", source: "TDLR_TABS", filed_date: new Date("2026-12-03T00:00:00Z"), source_url: "https://example.com/registration" }),
      filing({ filed_date: new Date("2026-12-04T00:00:00Z") }),
    ]);
    assert.equal(early.signal_date, "2026-12-03T00:00:00.000Z");
    assert.equal(early.signal_source_url, "https://example.com/registration");
  });

  it("links to the building permit behind the signal even if newer records fill the evidence list", () => {
    const permit = filing({
      filing_id: "building",
      is_building_permit: true,
      filed_date: row().building_permit_filed_date,
      source_url: "https://example.com/building",
    });
    const newerFilings = Array.from({ length: MAX_EVIDENCE_PER_PROJECT }, (_, i) =>
      filing({ filing_id: `newer${i}`, filed_date: new Date("2026-12-01T00:00:00Z") })
    );
    const lead = assembleProject(row(), [...newerFilings, permit]);
    assert.equal(lead.signal_date, "2026-11-27T00:00:00.000Z");
    assert.equal(lead.signal_source_url, permit.source_url);
    assert.ok(!lead.evidence.some((e) => e.filing_id === permit.filing_id));
    assert.equal(assembleProject(row(), newerFilings).signal_source_url, null);
  });

  it("orders trades consistently, lists newest evidence first, caps evidence, and validates", () => {
    const filings = Array.from({ length: 12 }, (_, i) =>
      filing({ filing_id: `f${i}`, filed_date: new Date(Date.UTC(2026, 10, i + 1)) })
    );
    const lead = assembleProject(row(), filings);
    assert.deepEqual(lead.trades.map((t) => t.trade), ["COMMERCIAL_HVAC", "PLUMBING"]);
    assert.equal(lead.evidence.length, MAX_EVIDENCE_PER_PROJECT);
    assert.equal(lead.evidence[0].filing_id, "f11");
    assert.equal(LeadProjectSchema.safeParse(lead).success, true);
  });
});

describe("helpers", () => {
  it("escapes LIKE wildcards in search text", () => {
    assert.equal(likePattern("50%_off\\"), "%50\\%\\_off\\\\%");
  });

  it("cleans display addresses without losing information", () => {
    assert.equal(cleanAddress("5201 W LEDBETTER DR, Dallas, TX", "Dallas, TX"), "5201 W LEDBETTER DR");
    assert.equal(
      cleanAddress("4860 Mountain Creek Parkway 4860 Mountain Creek Parkway", "Dallas, TX"),
      "4860 Mountain Creek Parkway"
    );
    assert.equal(cleanAddress("100 Dallas Pkwy", "Dallas, TX"), "100 Dallas Pkwy");
  });

  it("cleans Dallas permit type labels", () => {
    assert.equal(cleanPermitType("Commercial New Construction Permit"), "Commercial New Construction");
  });

  it("rejects out-of-range filters", () => {
    assert.equal(LeadFiltersSchema.safeParse({ limit: "500" }).success, false);
    assert.equal(LeadFiltersSchema.safeParse({ stage: "BOGUS" }).success, false);
    assert.deepEqual(LeadFiltersSchema.parse({ minPriority: "80" }), { minPriority: 80 });
  });
});

describe("priority", () => {
  it("labels backend 1-100 scores", () => {
    assert.equal(priorityLabel(100), "Hot");
    assert.equal(priorityLabel(ALERT_THRESHOLD), "Strong");
    assert.equal(priorityLabel(70), "Possible");
    assert.equal(priorityLabel(40), "Low");
  });

  it("names the relevant trades when no matching permit was found", () => {
    const lead = assembleProject(row(), []);
    assert.equal(leadSignalLabel(lead), "No matching HVAC or plumbing permits found");
    assert.equal(leadSignalLabel({ ...lead, trades: [lead.trades[0]] }), "No matching HVAC permit found");
  });
});

describe("call opener and job size", () => {
  it("uses only record facts and the company's own words", () => {
    const lead = assembleProject(row({ signal_filing_id: "b" }), [
      filing({ filing_id: "b", is_building_permit: true, filed_date: row().building_permit_filed_date, work_description: "Interior finish out for a dental clinic" }),
    ]);
    const opener = callOpener(lead, { tenant_name: "Acme Mechanical", outreach_profile: "We're a licensed DFW mechanical contractor." });
    assert.equal(
      opener,
      'Hi, this is [your name] with Acme Mechanical. I saw a building permit dated Nov 27, 2026 for "Interior finish out for a dental clinic" ' +
        "at 100 MAIN ST (2,000 sq ft). We're a licensed DFW mechanical contractor. Could you point me to whoever handles HVAC, Plumbing " +
        "quotes and let me know whether bids are still open or when you expect to take them?"
    );
    assert.doesNotMatch(callOpener(lead, { tenant_name: "Acme Mechanical", outreach_profile: null }), /licensed/);
  });

  it("filters by job size band and keeps unknown sizes only for Any size", () => {
    const base = SAMPLE_LEADS[1];
    const leads = [
      { ...base, project_id: "core", size_band: "CORE" as const },
      { ...base, project_id: "mega", size_band: "MEGA" as const },
      { ...base, project_id: "unknown", size_band: null },
    ];
    assert.deepEqual(filterSampleLeads(leads, ["PLUMBING"], { sizeBand: "MEGA" }).map((l) => l.project_id), ["mega"]);
    assert.equal(filterSampleLeads(leads, ["PLUMBING"], {}).length, 3);
    assert.equal(LeadFiltersSchema.safeParse({ sizeBand: "HUGE" }).success, false);
  });
});

describe("Today", () => {
  const at = (iso: string) => new Date(iso);
  const worked = (over: Partial<LeadProject>) => ({ ...SAMPLE_LEADS[1], ...over }) as LeadProject;

  it("brings worked jobs back when they change or go quiet, record changes first", () => {
    const now = at("2026-12-06T16:00:00Z");
    const contactedLongAgo = worked({ project_id: "c-old", status: "CONTACTED", status_updated_at: "2026-12-02T15:00:00Z" });
    const contactedRecently = worked({ project_id: "c-new", status: "CONTACTED", status_updated_at: "2026-12-05T15:00:00Z" });
    const bidding = worked({ project_id: "b", status: "BIDDING", status_updated_at: "2026-11-28T15:00:00Z" });
    const savedWithPermit = worked({
      project_id: "s", status: "SAVED", status_updated_at: "2026-12-05T15:00:00Z",
      saved_trade_filings: [{ trade: "PLUMBING", filing_id: "f", permit_number: "PP26-1", filed_date: "2026-12-05T00:00:00Z", source_url: "" }],
    });
    const savedQuiet = worked({ project_id: "s-quiet", status: "SAVED", status_updated_at: "2026-11-01T15:00:00Z" });
    const denied = { ...contactedLongAgo, project_id: "denied", signal_check: "CLOSED" } as const;

    const picked = pickFollowUps([contactedLongAgo, contactedRecently, bidding, savedWithPermit, savedQuiet, denied], now);
    assert.deepEqual(picked.map((f) => f.lead.project_id), ["s", "b", "c-old"]);
    assert.match(picked[0].reason, /Plumbing permit \(PP26-1\) was filed after you saved/);
    assert.match(picked[2].reason, /called 4 days ago/);
    assert.equal(followUpReason(contactedRecently, now), null);
  });

  it("counts jobs worked on today's DFW date and snoozes until the next DFW day", () => {
    // 11:30 PM Dec 5 in Dallas is already Dec 6 in UTC.
    const lateEvening = at("2026-12-06T05:30:00Z");
    assert.equal(tomorrowDfw(lateEvening), "2026-12-06");
    assert.equal(tomorrowDfw(at("2026-12-06T16:00:00Z")), "2026-12-07");
    const now = at("2026-12-06T16:00:00Z");
    const leads = [
      worked({ project_id: "a", status_updated_at: "2026-12-06T14:00:00Z" }),
      worked({ project_id: "b", status_updated_at: "2026-12-06T05:30:00Z" }),
      worked({ project_id: "c", status_updated_at: null }),
    ];
    assert.equal(workedToday(leads, now), 1);
  });

  it("hides snoozed jobs from Today until their date, and only there", async () => {
    const gateway = new SampleGateway();
    const target = SAMPLE_LEADS[0].project_id;
    await gateway.snooze(target, tomorrowDfw());
    assert.ok(!(await gateway.getLeads({ snoozed: "hide" })).projects.some((p) => p.project_id === target));
    assert.ok((await gateway.getLeads({})).projects.some((p) => p.project_id === target));
    await gateway.snooze(target, null);
    assert.ok((await gateway.getLeads({ snoozed: "hide" })).projects.some((p) => p.project_id === target));
    await assert.rejects(() => gateway.snooze("nope", tomorrowDfw()), { code: "NOT_FOUND" });
  });
});

describe("sample data", () => {
  it("validates against the API schema and never invents source links", () => {
    for (const lead of SAMPLE_LEADS) {
      assert.equal(LeadProjectSchema.safeParse(lead).success, true, lead.project_id);
      assert.ok(lead.evidence.every((e) => e.source_url === ""));
      assert.equal(lead.signal_source_url, null);
    }
  });

  it("filters by subscribed trades, stage, priority and search text", () => {
    const plumbingOnly = filterSampleLeads(SAMPLE_LEADS, ["PLUMBING"], {});
    assert.ok(plumbingOnly.every((l) => l.trades.every((t) => t.trade === "PLUMBING")));
    assert.ok(filterSampleLeads(SAMPLE_LEADS, ["COMMERCIAL_HVAC"], { stage: "EARLY_TDLR_REGISTRATION" }).every((l) => l.stage === "EARLY_TDLR_REGISTRATION"));
    assert.ok(filterSampleLeads(SAMPLE_LEADS, ["PLUMBING"], { minPriority: 90 }).every((l) => l.priority >= 90));
    assert.deepEqual(filterSampleLeads(SAMPLE_LEADS, ["PLUMBING"], { q: "demo blvd" }).map((l) => l.project_id), ["sample-3"]);
  });

  it("requires at least one trade when saving", async () => {
    await assert.rejects(() => new SampleGateway().updateTrades([]), { code: "INVALID_INPUT" });
  });
});

describe("outreach guidance", () => {
  const lead = (stage: "MISSING_TRADE_PERMIT" | "EARLY_TDLR_REGISTRATION", daysAgo: number) =>
    assembleProject(
      row({
        stage,
        building_permit_filed_date: stage === "MISSING_TRADE_PERMIT" ? new Date(NOW.getTime() - daysAgo * 86_400_000) : null,
      }),
      stage === "EARLY_TDLR_REGISTRATION"
        ? [filing({ filing_id: "t", source: "TDLR_TABS", filed_date: new Date(NOW.getTime() - daysAgo * 86_400_000) })]
        : []
    );

  it("counts local calendar days, not UTC midnights or rolling 24-hour periods", () => {
    const permit = "2026-11-30T00:00:00.000Z";
    assert.equal(recordAge(permit, new Date("2026-12-06T05:59:00Z")), 5);
    assert.equal(recordAge(permit, new Date("2026-12-06T06:00:00Z")), 6);
    assert.equal(recordAge("2026-12-06T00:00:00.000Z", NOW), null);
    assert.equal(recordAge("invalid", NOW), null);
  });

  it("changes the suggested action at the soonest trade's historical timing thresholds", () => {
    const project = lead("MISSING_TRADE_PERMIT", 22);
    const fresh = outreachGuidance(project, 22);
    assert.equal(fresh.action, "Call first");
    assert.match(fresh.detail, /Plumbing permit timing \(about 22 days\)/);
    assert.equal(outreachGuidance(project, 23).action, "Verify first");
    assert.equal(outreachGuidance(project, 47).action, "Verify first");
    assert.equal(outreachGuidance(project, 48).action, "Deprioritize");
    assert.equal(outreachGuidance(project, null).action, "Verify first");
  });

  it("uses the job's own city timing when measured (Fort Worth is slower than Dallas)", () => {
    const fortWorth = {
      ...lead("MISSING_TRADE_PERMIT", 30),
      jurisdiction: "Fort Worth, TX",
      timing: { PLUMBING: { median: 46, p75: 70 }, COMMERCIAL_HVAC: { median: 72, p75: 86 } },
    };
    const guidance = outreachGuidance(fortWorth, 30);
    assert.equal(guidance.action, "Call first");
    assert.match(guidance.detail, /about 46 days/);
    assert.equal(outreachGuidance({ ...fortWorth, timing: { PLUMBING: fortWorth.timing.PLUMBING } }, 1).action, "Verify first");
  });

  it("recommends research for state registrations rather than treating them as open bids", () => {
    assert.equal(outreachGuidance(lead("EARLY_TDLR_REGISTRATION", 3), 3).action, "Research first");
  });

  it("recommends verifying when trade records are unavailable and identifies the source of the record", () => {
    const unknown = assembleProject(
      row({ stage: "NEW_COMMERCIAL_PERMIT", jurisdiction: "Plano, TX" }),
      [
        filing({
          filing_id: "c",
          source: "APPRAISAL_DISTRICT",
          is_building_permit: true,
          filed_date: row().building_permit_filed_date,
          permit_type_raw: "Finish Out",
          project_name: "ELLIE MENTAL HEALTH",
        }),
      ]
    );
    assert.equal(outreachGuidance(unknown, 8).action, "Verify first");
    assert.equal(unknown.signal_source, "APPRAISAL_DISTRICT");
    assert.equal(leadSignalLabel(unknown), "Commercial building permit found");
    assert.equal(unknown.title, "Ellie mental health");
    assert.equal(LeadProjectSchema.safeParse(unknown).success, true);
  });

  it("flags jobs as new only while untouched and for 3 days", () => {
    const fresh = assembleProject(row({ first_seen: new Date(NOW.getTime() - 86_400_000) }), []);
    assert.equal(isNew(fresh, NOW), true);
    assert.equal(isNew({ ...fresh, status: "SAVED" }, NOW), false);
    assert.equal(isNew({ ...fresh, first_seen: new Date(NOW.getTime() - 5 * 86_400_000).toISOString() }, NOW), false);
  });
});

describe("inbox workflow (sample gateway)", () => {
  it("filters by the suggested action, not just by permit stage", () => {
    const [registration, permit] = SAMPLE_LEADS;
    const recent = new Date(Date.now() - 86_400_000).toISOString();
    const older = new Date(Date.now() - 35 * 86_400_000).toISOString();
    const leads = [
      { ...registration, signal_date: recent },
      { ...permit, signal_date: recent },
      { ...permit, project_id: "older-permit", signal_date: older },
      { ...permit, project_id: "missing-timing", jurisdiction: "Fort Worth, TX", signal_date: recent },
      { ...permit, project_id: "past-range", signal_date: new Date(Date.now() - 60 * 86_400_000).toISOString() },
      { ...registration, project_id: "already-saved", status: "SAVED" as const },
    ];
    const trades = ["PLUMBING"] as const;
    assert.deepEqual(filterSampleLeads(leads, trades, { outreach: "call" }).map((p) => p.project_id), [permit.project_id]);
    assert.deepEqual(filterSampleLeads(leads, trades, { preset: "next5", outreach: "research" }).map((p) => p.project_id), [registration.project_id]);
    assert.equal(filterSampleLeads(leads, trades, { outreach: "call", city: "Fort Worth, TX" }).length, 0);
    assert.deepEqual(
      filterSampleLeads(leads, trades, { outreach: "verify" }).map((p) => p.project_id).sort(),
      ["missing-timing", "older-permit"]
    );
    assert.deepEqual(filterSampleLeads(leads, trades, { outreach: "deprioritize" }).map((p) => p.project_id), ["past-range"]);
  });

  it("moves a job between tabs and keeps counts consistent", async () => {
    const gateway = new SampleGateway();
    const before = await gateway.getCounts();
    const first = (await gateway.getLeads({ view: "inbox" })).projects[0];

    await gateway.setStatus(first.project_id, "BIDDING");
    const after = await gateway.getCounts();
    assert.equal(after.inbox, before.inbox - 1);
    assert.equal(after.active, before.active + 1);
    assert.ok((await gateway.getLeads({ view: "active" })).projects.some((p) => p.project_id === first.project_id));

    await gateway.setStatus(first.project_id, "NEW");
    assert.deepEqual(await gateway.getCounts(), before);
  });

  describe("My Next 5", () => {
    it("keeps unknown sizes unless a minimum is selected, and includes the threshold itself", () => {
      const base = SAMPLE_LEADS[0];
      const leads = [
        { ...base, project_id: "exact-size", area_sqft: 10_000 },
        { ...base, project_id: "unknown-size", area_sqft: null },
        { ...base, project_id: "too-small", area_sqft: 9_999 },
      ];
      const trades = ["PLUMBING"] as const;
      assert.equal(filterSampleLeads(leads, trades, { preset: "next5" }).length, 3);
      assert.deepEqual(
        filterSampleLeads(leads, trades, { preset: "next5", minAreaSqft: 10_000 }).map((lead) => lead.project_id),
        ["exact-size"]
      );
    });
    it("keeps only strong, unworked pilot-city records and caps the list before pagination", () => {
      const base = SAMPLE_LEADS[0];
      const recentDate = new Date(Date.now() - 86_400_000).toISOString();
      const staleDate = new Date(Date.now() - 10 * 86_400_000).toISOString();
      const recent = Array.from({ length: 5 }, (_, i) => ({
        ...base, project_id: `recent${i}`, signal_date: recentDate,
      }));
      const results = filterSampleLeads([
        ...recent,
        { ...base, project_id: "older", priority: 100 },
        { ...base, project_id: "late-import", signal_date: staleDate, priority: 100 },
        { ...base, project_id: "future", signal_date: new Date(Date.now() + 86_400_000).toISOString() },
        { ...base, project_id: "out-of-pilot", jurisdiction: "Frisco, TX", signal_date: recentDate },
        { ...base, project_id: "weak", priority: 79, signal_date: recentDate },
        { ...base, project_id: "worked", status: "SAVED", signal_date: recentDate },
        { ...base, project_id: "incomplete-application", signal_date: recentDate, signal_check: "INCOMPLETE" as const },
        { ...base, project_id: "unrecognized-status", signal_date: recentDate, signal_check: "UNRECOGNIZED_STATUS" as const },
        {
          ...base, project_id: "same-parcel", signal_date: recentDate,
          trades: base.trades.map((t) => ({
            ...t, same_parcel_permit: { permit_number: "PP1", address: "1 Next Door St", filed_date: "2026-12-01", source_url: "" },
          })),
        },
      ], ["PLUMBING"], { preset: "next5" });
      assert.deepEqual(results.map((l) => l.project_id), recent.map((l) => l.project_id));
      assert.ok(results.every((l) => l.trades.length === 1 && l.trades[0].trade === "PLUMBING"));
    });

    it("removes saved leads from the shortlist without removing them from the full workspace", async () => {
      const gateway = new SampleGateway();
      const first = (await gateway.getLeads({ preset: "next5" })).projects[0];
      assert.ok(first);
      assert.match(callOpener(first), /Texas project registration.*whether bids are still open/);
      assert.match(callOpener(first), /\[your company\]/);
      await gateway.setStatus(first.project_id, "SAVED");
      assert.ok(!(await gateway.getLeads({ preset: "next5" })).projects.some((p) => p.project_id === first.project_id));
      assert.ok((await gateway.getLeads({ view: "saved" })).projects.some((p) => p.project_id === first.project_id));
    });
  });

  it("rejects statuses for jobs that are not in the account", async () => {
    await assert.rejects(() => new SampleGateway().setStatus("nope", "SAVED"), { code: "NOT_FOUND" });
  });
});

describe("contractor license verification rules", () => {
  it("normalizes printed license numbers to TDLR's stored form", () => {
    assert.equal(normalizeLicenseNumber("TACLA00002865C"), "2865");
    assert.equal(normalizeLicenseNumber("ECL 2865"), "2865");
    assert.equal(normalizeLicenseNumber("abc"), null);
  });

  it("accepts only an unexpired A/C or Electrical Contractor license", () => {
    const today = "2026-12-05";
    const acActive = { license_number: "2865", license_type: "A/C Contractor", business_name: "ACME AIR LLC", license_expiration_date_mmddccyy: "02/06/2027" };
    const ok = selectLicense([acActive], today);
    assert.deepEqual(ok, { ok: true, license: { number: "2865", type: "A/C Contractor", business_name: "ACME AIR LLC", expires_on: "2027-02-06" } });

    const expired = selectLicense([{ ...acActive, license_expiration_date_mmddccyy: "01/01/2025" }], today);
    assert.equal(expired.ok ? "ok" : expired.code, "LICENSE_EXPIRED");

    const technician = selectLicense([{ ...acActive, license_type: "A/C Technician" }], today);
    assert.equal(technician.ok ? "ok" : technician.code, "LICENSE_NOT_FOUND");
  });
});

describe("onboarding form", () => {
  const valid = { company_name: "Acme Air", trades: ["COMMERCIAL_HVAC"], accept_terms: true };

  it("requires company name, a trade and accepted terms", () => {
    assert.equal(OnboardingSchema.safeParse(valid).success, true);
    assert.equal(OnboardingSchema.safeParse({ ...valid, accept_terms: false }).success, false);
    assert.equal(OnboardingSchema.safeParse({ ...valid, trades: [] }).success, false);
    assert.equal(OnboardingSchema.safeParse({ ...valid, company_name: " " }).success, false);
  });

  it("validates ZIP codes and drops empty optional fields", () => {
    assert.equal(OnboardingSchema.safeParse({ ...valid, zip_codes: ["7520"] }).success, false);
    const parsed = OnboardingSchema.parse({ ...valid, zip_codes: ["75201"], website: "  ", license_number: "" });
    assert.equal(parsed.website, undefined);
    assert.equal(parsed.license_number, undefined);
  });
});

describe("cleanDallasDescription", () => {
  it("extracts the scope from an MCR-prefixed Location Address / Scope of Work blob", () => {
    const raw =
      "MCR Location Address: 2699 Howell Street Dallas, TX 75204 Scope of Work: Interior tenant " +
      "buildout to a partial floor suite on the 5th floor, 20,833 RSF; there will be architectural " +
      "and MEPFP alterations, as well as structural add for a hanging foldable partition.";
    const cleaned = cleanDallasDescription(raw);
    assert.ok(cleaned, "should not be null");
    assert.ok(cleaned!.startsWith("Interior tenant buildout"), `got: ${cleaned}`);
    assert.ok(!/Location Address/i.test(cleaned!), "must not contain the Location Address boilerplate");
    assert.ok(!/^MCR\b/.test(cleaned!), "must not keep the MCR routing prefix");
  });

  it("returns null for a bare Location Address with no scope section", () => {
    assert.equal(cleanDallasDescription("MCR Location Address: 2699 Howell Street Dallas, TX 75204"), null);
  });

  it("leaves a clean description unchanged", () => {
    assert.equal(cleanDallasDescription("New rooftop HVAC units for suite 300"), "New rooftop HVAC units for suite 300");
  });
  it("converts an ALL CAPS Dallas description to sentence case", () => {
    const result = cleanDallasDescription("RENOVATION OF EXISTING MEDICAL OFFICE SPACE TO NEW MEDICAL OFFICE SPACE");
    assert.equal(result, "Renovation of existing medical office space to new medical office space");
  });
});

describe("normalizeCaps", () => {
  it("lowercases predominantly uppercase strings to sentence case", () => {
    assert.equal(normalizeCaps("RENOVATION OF EXISTING MEDICAL OFFICE SPACE"), "Renovation of existing medical office space");
  });
  it("leaves mixed-case strings unchanged", () => {
    assert.equal(normalizeCaps("Interior tenant buildout, 20,833 RSF"), "Interior tenant buildout, 20,833 RSF");
  });
});