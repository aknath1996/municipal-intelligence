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
  priority: number;
  stage: LeadStage;
  status: LeadStatus | null;
  status_updated_at: Date | null;
  first_seen: Date | null;
  latitude: number | null;
  longitude: number | null;
  trades: { lead_id: string; trade: string; priority_score: number; summary: string }[];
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
  tdlr_parties: { owner?: string; design_firm?: string } | null;
  tdlr_schedule: { start_date?: string; completion_date?: string } | null;
}

export const MAX_EVIDENCE_PER_PROJECT = 10;

const BUILDING_PREFIXES = [/^Building \(BU\) /, /\s+Permit$/];

/** "Building (BU) Commercial  Finish Out" -> "Commercial Finish Out". */
export function cleanPermitType(raw: string): string {
  return BUILDING_PREFIXES.reduce((s, re) => s.replace(re, ""), raw).replace(/\s+/g, " ").trim();
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const byNewest = (a: FilingRow, b: FilingRow) =>
  (b.filed_date?.getTime() ?? 0) - (a.filed_date?.getTime() ?? 0);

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
  const namedTdlr = tdlr.find((f) => f.project_name);

  // Generic permit types ("Commercial Building Permit", "CP") say little; prefer
  // the permit's tenant/business name, then its composed description.
  const generic = building[0] && building[0].source !== "DALLAS_OPENDATA";
  const buildingTitle = building[0]
    ? building[0].project_name ||
      (generic && building[0].work_description) ||
      cleanPermitType(building[0].permit_type_raw)
    : null;
  const title = namedTdlr?.project_name ?? buildingTitle ?? address;

  const description =
    tdlr.find((f) => f.work_description)?.work_description ??
    building.find((f) => f.work_description)?.work_description ??
    null;
  const scope = description === title ? null : description;

  const buildingDate = row.building_permit_filed_date;
  const signalRecord = row.stage === "EARLY_TDLR_REGISTRATION"
    ? tdlr[0]
    : buildingDate
      ? building.find((f) => f.filed_date?.getTime() === buildingDate.getTime())
      : building[0];
  const signal = row.stage === "EARLY_TDLR_REGISTRATION"
    ? signalRecord?.filed_date ?? null
    : buildingDate ?? signalRecord?.filed_date ?? null;

  const projectParties: NonNullable<LeadProject["project_parties"]> = [];
  const mainBuilding = buildingDate
    ? building.find((f) => f.filed_date?.getTime() === buildingDate.getTime())
    : building[0];
  if (mainBuilding?.contractor_raw) {
    projectParties.push({ role: "permit_contractor", name: mainBuilding.contractor_raw, source_url: mainBuilding.source_url });
  }
  const registration = tdlr[0];
  const schedule = registration?.tdlr_schedule;
  if (registration?.tdlr_parties) {
    for (const role of ["owner", "design_firm"] as const) {
      const name = registration.tdlr_parties[role];
      if (name) projectParties.push({ role, name, source_url: registration.source_url });
    }
  }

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
    .sort((a, b) => TRADES.indexOf(a.trade) - TRADES.indexOf(b.trade));

  const savedAt = row.status === "SAVED" ? row.status_updated_at : null;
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
    contractor: row.contractor_raw,
    ...(projectParties.length > 0 ? { project_parties: projectParties } : {}),
    ...(registration && (schedule?.start_date || schedule?.completion_date)
      ? { planned_schedule: { ...schedule, source_url: registration.source_url } }
      : {}),
    scope,
    signal_date: iso(signal),
    signal_source: signalRecord?.source ?? null,
    signal_source_url: signalRecord?.source_url || null,
    status: row.status ?? "NEW",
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
