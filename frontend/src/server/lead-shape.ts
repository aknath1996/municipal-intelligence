import { Evidence, LeadProject, LeadStage, LeadStatus, PermitSource, Trade, TRADES } from "@/lib/validators";
import { recordAge, recordCalendarDaysFrom } from "@/lib/priority";

/** Row returned by the grouped lead query in queries.ts. */
export interface ProjectRow {
  project_id: string;
  canonical_address: string;
  jurisdiction: string;
  zip_code: string | null;
  latest_valuation_usd: number | null;
  latest_area_sqft: number | null;
  contractor_raw: string | null;
  building_permit_filed_date: Date | null;
  signal_filing_id: string | null;
  signal_check: LeadProject["signal_check"];
  other_building_permits: number | null;
  size_band: LeadProject["size_band"];
  priority: number;
  stage: LeadStage;
  status: LeadStatus | null;
  status_updated_at: Date | null;
  status_note?: string | null;
  first_seen: Date | null;
  latitude: number | null;
  longitude: number | null;
  trades: {
    lead_id: string;
    trade: string;
    priority_score: number;
    summary: string;
    same_parcel_permit?: { permit_number: string; address: string; filed_date: string; source_url: string } | null;
  }[];
}

export interface FilingRow {
  filing_id: string;
  project_id: string;
  source: PermitSource;
  external_permit_number: string;
  permit_type_raw: string;
  is_building_permit: boolean;
  trade: string | null;
  status: string | null;
  filed_date: Date | null;
  work_description: string | null;
  project_name: string | null;
  source_url: string;
  contractor_raw: string | null;
  hydrated_license?: string | null;
  hydrated_applicant?: string | null;
  hydrated_contractor_phone?: string | null;
  hydrated_contractor_website?: string | null;
  hydrated_contractor_estimating_email?: string | null;
  hydrated_contractor_estimating_phone?: string | null;
  hydrated_contractor_estimator_name?: string | null;
  hydrated_contractor_estimator_title?: string | null;
  hydrated_contractor_bid_portal_url?: string | null;
  hydrated_contractor_bid_desk_source?: string | null;
  hydrated_applicant_phone?: string | null;
  hydrated_applicant_website?: string | null;
  hydrated_applicant_estimating_email?: string | null;
  hydrated_applicant_estimating_phone?: string | null;
  hydrated_applicant_estimator_name?: string | null;
  hydrated_applicant_estimator_title?: string | null;
  hydrated_applicant_bid_portal_url?: string | null;
  hydrated_applicant_bid_desk_source?: string | null;
  hydrated_design_firm_phone?: string | null;
  hydrated_design_firm_website?: string | null;
  hydrated_design_firm_estimating_email?: string | null;
  hydrated_design_firm_estimating_phone?: string | null;
  hydrated_design_firm_estimator_name?: string | null;
  hydrated_design_firm_estimator_title?: string | null;
  hydrated_design_firm_bid_portal_url?: string | null;
  hydrated_design_firm_bid_desk_source?: string | null;
  tdlr_parties: { owner?: string; design_firm?: string } | null;
  tdlr_schedule: { start_date?: string; completion_date?: string } | null;
}

export const MAX_EVIDENCE_PER_PROJECT = 10;

const BUILDING_PREFIXES = [/^Building \(BU\) /, /\s+Permit$/];

/** "Building (BU) Commercial  Finish Out" -> "Commercial Finish Out". */
export function cleanPermitType(raw: string): string {
  return BUILDING_PREFIXES.reduce((s, re) => s.replace(re, ""), raw).replace(/\s+/g, " ").trim();
}

// City of Dallas staff prepend routing codes, review-meeting notes and
// staff-directed hold notes to the applicant's description.
const DALLAS_NOTES = [
  /"?\s*\bdo\s+not\s+(?:issue|process)\b.{0,40}?\bsee\s+[a-z]+\b\s*"?/gi,
  /\battn:?\s+(?:to\s+)?[^,-]*[,-]\s*/gi,
];
const DALLAS_ROUTING_PREFIX = new RegExp(
  "^(?:" + [
    "[^\\p{L}\\p{N}(]+",
    "in\\s+person\\b",
    "q\\s*-?\\s*team(?:\\s+(?:meeting|inhouse|in\\s*house|project|review|qr|migrated))?\\b",
    "meeting\\b",
    "cancell?ed\\s+per\\s+applicants?'?\\s+request\\b",
    "tbd\\b",
    "(?:zo|bc|bu|mcr|dsst)\\b",
    "expedited?\\b",
    "standard\\s+review\\b",
    "project\\s+name\\b",
    "\\d{1,2}\\.\\d{1,2}\\.\\d{2,4}\\b",
    "\\([^)]{0,20}\\)",
  ].join("|") + ")\\s*",
  "iu"
);
const DALLAS_TITLE_MAX = 100;

/**
 * If a string is predominantly uppercase (city permit databases often store
 * descriptions in ALL CAPS), convert to sentence case. Mixed-case strings
 * are returned unchanged.
 */
export function normalizeCaps(text: string): string {
  const letters = text.replace(/[^a-zA-Z]/g, "");
  if (letters.length <= 4) return text.charAt(0).toUpperCase() + text.slice(1);
  const upperRatio = (text.match(/[A-Z]/g) ?? []).length / letters.length;
  const base = upperRatio > 0.7 ? text.charAt(0).toUpperCase() + text.slice(1).toLowerCase() : text;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** The applicant's own words from a Dallas permit description, without staff routing notes. */
export function cleanDallasDescription(raw: string | null): string | null {
  if (!raw) return null;
  let text = DALLAS_NOTES.reduce((s, re) => s.replace(re, " "), raw).replace(/\s+/g, " ").trim();
  // Strip leading staff routing prefixes (e.g. "MCR", "ZO") FIRST so the
  // "Location Address: … Scope of Work: …" boilerplate below sits at the start
  // and its ^-anchored match actually fires.
  for (let previous = ""; previous !== text; ) {
    previous = text;
    text = text.replace(DALLAS_ROUTING_PREFIX, "");
  }
  // Dallas permits often embed the whole record as
  // "Location Address: <addr> Scope of Work: <actual scope>" — keep only the scope.
  text = text.replace(/^Location\s+Address\s*:.*?\bScope\s+of\s+Work\s*:\s*/i, "").trim();
  // A bare "Location Address: …" with no scope section carries no description.
  if (/^Location\s+Address\s*:/i.test(text)) return null;
  return text.length >= 4 ? normalizeCaps(text) : null;
}

/** Opening sentence(s), or a word-boundary cut, so a long description can head a card. */
export function headline(text: string): string {
  const sentences = text.split(/(?<=[a-z0-9)]\.)\s+/i);
  let lead = "";
  // A very short first sentence ("2250 Connector Drive.") says little on its own.
  for (const sentence of sentences) {
    const next = `${lead} ${sentence.trim()}`.trim();
    if (next.length > DALLAS_TITLE_MAX) break;
    lead = next;
    if (lead.length >= 30) break;
  }
  if (lead.length >= 30 || (lead && lead.length === text.trim().length)) return lead.replace(/\.$/, "");
  const cut = text.slice(0, DALLAS_TITLE_MAX + 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), 60)).replace(/[\s,;:/-]+$/, "")}…`;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const byNewest = (a: FilingRow, b: FilingRow) =>
  (b.filed_date?.getTime() ?? 0) - (a.filed_date?.getTime() ?? 0);

function cityPermitLookup(jurisdiction: string, filing: FilingRow | undefined): LeadProject["city_permit_lookup"] {
  if (!filing?.is_building_permit) return;
  const number = filing.external_permit_number.trim();
  if (!number) return;
  if (jurisdiction === "Dallas, TX" && filing.source === "DALLAS_OPENDATA") {
    return {
      url: "https://aca-prod.accela.com/DALLASTX/Cap/CapHome.aspx?module=Building&TabName=Building",
      number,
      field: "Record Number",
    };
  }
  if (jurisdiction === "Fort Worth, TX" && filing.source === "CITY_OPEN_DATA") {
    return {
      url: "https://aca-prod.accela.com/CFW/Cap/CapHome.aspx?module=Development&TabName=Development",
      number,
      field: "Permit Number",
    };
  }
}

/**
 * Builds the card model. Headline: the newest TDLR project name when one
 * exists, otherwise the newest building permit's type. Nothing is invented:
 * missing facts stay null.
 */
export function assembleProject(row: ProjectRow, filings: FilingRow[], now = new Date()): LeadProject {
  const sorted = [...filings].sort(byNewest);
  const address = cleanAddress(row.canonical_address, row.jurisdiction);
  const tdlr = sorted.filter((f) => f.source === "TDLR_TABS");
  const building = sorted.filter((f) => f.is_building_permit);
  const early = row.stage === "EARLY_TDLR_REGISTRATION";

  // The exact record the pipeline based the leads on; older rows fall back to date matching.
  const buildingDate = row.building_permit_filed_date;
  const recorded = row.signal_filing_id ? sorted.find((f) => f.filing_id === row.signal_filing_id) : undefined;
  const signalRecord = recorded ?? (early
    ? tdlr[0]
    : buildingDate
      ? building.find((f) => f.filed_date?.getTime() === buildingDate.getTime())
      : building[0]);
  const signal = early
    ? signalRecord?.filed_date ?? null
    : buildingDate ?? signalRecord?.filed_date ?? null;
  const mainBuilding = signalRecord?.is_building_permit ? signalRecord : undefined;
  const permitLookup = early ? undefined : cityPermitLookup(row.jurisdiction, recorded);
  // A registration describes this lead only when it is the lead's own record.
  const registration = early ? (signalRecord?.source === "TDLR_TABS" ? signalRecord : tdlr[0]) : undefined;

  // Generic permit types ("Commercial Building Permit", "CP") say little; prefer
  // the permit's tenant/business name, then its composed description. Dallas
  // types are only "Commercial Alteration Addition"/"New Construction", so its
  // cleaned description heads the card.
  const dallasDescription = mainBuilding?.source === "DALLAS_OPENDATA"
    ? cleanDallasDescription(mainBuilding.work_description)
    : null;
  const generic = mainBuilding && mainBuilding.source !== "DALLAS_OPENDATA";
  const buildingTitle = mainBuilding
    ? mainBuilding.project_name ||
      (dallasDescription && headline(dallasDescription)) ||
      (generic && normalizeCaps(mainBuilding.work_description ?? "")) ||
      cleanPermitType(mainBuilding.permit_type_raw)
    : null;
  const rawTitle = (registration ? registration.project_name : buildingTitle) || address;
  const title = rawTitle === address ? rawTitle : normalizeCaps(rawTitle);

  const rawDescription = registration?.work_description ?? dallasDescription ?? mainBuilding?.work_description ?? null;
  const description = rawDescription ? normalizeCaps(rawDescription) : null;
  const scope = description === title || (dallasDescription && description === `${title}.`) ? null : description;

  const sameCompany = (a: string, b: string) =>
    a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");

  // Contact Path order: Stage 2 (building contractor -> applicant); Stage 1 (design firm -> owner).
  const projectParties: NonNullable<LeadProject["project_parties"]> = [];
  if (mainBuilding?.contractor_raw) {
    projectParties.push({
      role: "permit_contractor",
      name: mainBuilding.contractor_raw,
      ...(mainBuilding.hydrated_license ? { license: mainBuilding.hydrated_license } : {}),
      ...(mainBuilding.hydrated_contractor_phone ? { phone: mainBuilding.hydrated_contractor_phone } : {}),
      ...(mainBuilding.hydrated_contractor_website ? { website: mainBuilding.hydrated_contractor_website } : {}),
      ...(mainBuilding.hydrated_contractor_estimating_email ? { estimating_email: mainBuilding.hydrated_contractor_estimating_email } : {}),
      ...(mainBuilding.hydrated_contractor_estimating_phone ? { estimating_phone: mainBuilding.hydrated_contractor_estimating_phone } : {}),
      ...(mainBuilding.hydrated_contractor_estimator_name ? { estimator_name: mainBuilding.hydrated_contractor_estimator_name } : {}),
      ...(mainBuilding.hydrated_contractor_estimator_title ? { estimator_title: mainBuilding.hydrated_contractor_estimator_title } : {}),
      ...(mainBuilding.hydrated_contractor_bid_portal_url ? { bid_portal_url: mainBuilding.hydrated_contractor_bid_portal_url } : {}),
      ...(mainBuilding.hydrated_contractor_bid_desk_source ? { bid_desk_source: mainBuilding.hydrated_contractor_bid_desk_source } : {}),
      source_url: mainBuilding.source_url,
    });
  }
  if (
    mainBuilding?.hydrated_applicant &&
    (!mainBuilding.contractor_raw || !sameCompany(mainBuilding.hydrated_applicant, mainBuilding.contractor_raw))
  ) {
    projectParties.push({
      role: "permit_applicant",
      name: mainBuilding.hydrated_applicant,
      ...(mainBuilding.hydrated_applicant_phone ? { phone: mainBuilding.hydrated_applicant_phone } : {}),
      ...(mainBuilding.hydrated_applicant_website ? { website: mainBuilding.hydrated_applicant_website } : {}),
      ...(mainBuilding.hydrated_applicant_estimating_email ? { estimating_email: mainBuilding.hydrated_applicant_estimating_email } : {}),
      ...(mainBuilding.hydrated_applicant_estimating_phone ? { estimating_phone: mainBuilding.hydrated_applicant_estimating_phone } : {}),
      ...(mainBuilding.hydrated_applicant_estimator_name ? { estimator_name: mainBuilding.hydrated_applicant_estimator_name } : {}),
      ...(mainBuilding.hydrated_applicant_estimator_title ? { estimator_title: mainBuilding.hydrated_applicant_estimator_title } : {}),
      ...(mainBuilding.hydrated_applicant_bid_portal_url ? { bid_portal_url: mainBuilding.hydrated_applicant_bid_portal_url } : {}),
      ...(mainBuilding.hydrated_applicant_bid_desk_source ? { bid_desk_source: mainBuilding.hydrated_applicant_bid_desk_source } : {}),
      source_url: mainBuilding.source_url,
    });
  }
  const schedule = registration?.tdlr_schedule;
  if (registration?.tdlr_parties) {
    for (const role of ["design_firm", "owner"] as const) {
      const name = registration.tdlr_parties[role];
      if (!name) continue;
      if (role === "design_firm") {
        projectParties.push({
          role,
          name,
          ...(registration.hydrated_design_firm_phone ? { phone: registration.hydrated_design_firm_phone } : {}),
          ...(registration.hydrated_design_firm_website ? { website: registration.hydrated_design_firm_website } : {}),
          ...(registration.hydrated_design_firm_estimating_email ? { estimating_email: registration.hydrated_design_firm_estimating_email } : {}),
          ...(registration.hydrated_design_firm_estimating_phone ? { estimating_phone: registration.hydrated_design_firm_estimating_phone } : {}),
          ...(registration.hydrated_design_firm_estimator_name ? { estimator_name: registration.hydrated_design_firm_estimator_name } : {}),
          ...(registration.hydrated_design_firm_estimator_title ? { estimator_title: registration.hydrated_design_firm_estimator_title } : {}),
          ...(registration.hydrated_design_firm_bid_portal_url ? { bid_portal_url: registration.hydrated_design_firm_bid_portal_url } : {}),
          ...(registration.hydrated_design_firm_bid_desk_source ? { bid_desk_source: registration.hydrated_design_firm_bid_desk_source } : {}),
          source_url: registration.source_url,
        });
      } else {
        projectParties.push({ role, name, source_url: registration.source_url });
      }
    }
  }
  const sameAddress = early ? undefined : tdlr[0];

  const evidence: Evidence[] = sorted.slice(0, MAX_EVIDENCE_PER_PROJECT).map((f) => ({
    filing_id: f.filing_id,
    source: f.source,
    permit_number: f.external_permit_number,
    permit_type: f.permit_type_raw,
    filed_date: iso(f.filed_date),
    status: f.status,
    description: f.work_description,
    source_url: f.source_url,
  }));

  const trades = row.trades
    .filter((t): t is typeof t & { trade: Trade } => (TRADES as readonly string[]).includes(t.trade))
    .sort((a, b) => TRADES.indexOf(a.trade) - TRADES.indexOf(b.trade))
    .map(({ same_parcel_permit, ...t }) => (same_parcel_permit ? { ...t, same_parcel_permit } : t));

  const savedAt = row.status === "SAVED" && row.signal_check !== "CLOSED" ? row.status_updated_at : null;
  const savedTradeFilings = savedAt ? trades.flatMap(({ trade }) => {
    const filing = sorted.find((f) => {
      if (f.trade !== trade || f.is_building_permit || f.source === "TDLR_TABS" || !f.filed_date) return false;
      const date = f.filed_date.toISOString();
      const daysAfterSave = recordCalendarDaysFrom(date, savedAt);
      return daysAfterSave !== null && daysAfterSave > 0 && recordAge(date, now) !== null;
    });
    if (!filing?.filed_date) return [];
    return [{
      trade,
      filing_id: filing.filing_id,
      permit_number: filing.external_permit_number,
      filed_date: filing.filed_date.toISOString(),
      source_url: filing.source_url,
    }];
  }) : [];

  return {
    project_id: row.project_id,
    title,
    address,
    jurisdiction: row.jurisdiction,
    zip_code: row.zip_code,
    stage: row.stage,
    priority: row.priority,
    value_usd: row.latest_valuation_usd,
    area_sqft: row.latest_area_sqft,
    contractor: mainBuilding?.contractor_raw ?? null,
    ...(projectParties.length > 0 ? { project_parties: projectParties } : {}),
    ...(registration && (schedule?.start_date || schedule?.completion_date)
      ? { planned_schedule: { ...schedule, source_url: registration.source_url } }
      : {}),
    ...(sameAddress ? {
      address_registration: {
        permit_number: sameAddress.external_permit_number,
        filed_date: iso(sameAddress.filed_date),
        status: sameAddress.status,
        project_name: sameAddress.project_name,
        scope: sameAddress.work_description,
        ...(sameAddress.tdlr_parties?.owner ? { owner: sameAddress.tdlr_parties.owner } : {}),
        ...(sameAddress.tdlr_parties?.design_firm ? { design_firm: sameAddress.tdlr_parties.design_firm } : {}),
        ...(sameAddress.tdlr_schedule?.start_date ? { start_date: sameAddress.tdlr_schedule.start_date } : {}),
        ...(sameAddress.tdlr_schedule?.completion_date ? { completion_date: sameAddress.tdlr_schedule.completion_date } : {}),
        source_url: sameAddress.source_url,
      },
    } : {}),
    scope,
    signal_date: iso(signal),
    signal_source: signalRecord?.source ?? null,
    signal_source_url: signalRecord?.source_url || null,
    ...(permitLookup ? { city_permit_lookup: permitLookup } : {}),
    signal_status: signalRecord?.status ?? null,
    signal_check: row.signal_check ?? null,
    other_building_permits: row.other_building_permits ?? 0,
    size_band: row.size_band ?? null,
    status: row.status ?? "NEW",
    status_updated_at: iso(row.status_updated_at),
    ...(row.status_note ? { note: row.status_note } : {}),
    first_seen: iso(row.first_seen),
    latitude: row.latitude,
    longitude: row.longitude,
    trades,
    evidence,
    ...(savedTradeFilings.length > 0 ? { saved_trade_filings: savedTradeFilings } : {}),
  };
}

/** Escapes LIKE wildcards so user search text is matched literally. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * Display-only cleanup of a source address: drops a trailing "City, ST"
 * already shown via jurisdiction, and collapses an exactly repeated address
 * ("4860 Main St 4860 Main St") as some TDLR registrants type it.
 */
export function cleanAddress(address: string, jurisdiction: string): string {
  let out = address.trim().replace(/\s+/g, " ");
  const suffix = new RegExp(`,?\\s*${jurisdiction.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/,\s*/, ",?\\s*")}\\.?$`, "i");
  out = out.replace(suffix, "").trim();
  const words = out.split(" ");
  const half = words.length / 2;
  if (Number.isInteger(half) && half > 0 && words.slice(0, half).join(" ").toLowerCase() === words.slice(half).join(" ").toLowerCase()) {
    out = words.slice(0, half).join(" ");
  }
  return out;
}
