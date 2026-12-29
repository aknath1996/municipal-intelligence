/**
 * Config-driven data for the public SEO landing pages
 * (/texas/<city>/<trade>-leads and /tdlr-project-search).
 *
 * Adding one of the remaining nine covered Texas cities is a config-only change:
 * append a CityConfig below (with its real coverage_areas jurisdiction key and
 * an honest data-source paragraph) and its twelve-plus pages are generated,
 * linked, and added to the sitemap automatically. Do NOT invent coverage: a
 * city belongs here only once it is live in coverage_areas.
 */
import { LEGAL, PRICE_MONTHLY_USD, TRIAL_DAYS } from "./legal";

/** Canonical origin for sitemap/robots/canonical tags. Matches the app's existing convention (LEGAL.website, apex, no www). */
export const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL?.trim() || LEGAL.website).replace(/\/$/, "");

export interface TradeConfig {
  /** URL segment, e.g. "commercial-hvac-leads". */
  routeSlug: string;
  /** trade_leads.trade enum value. */
  dbTrade: "COMMERCIAL_HVAC" | "ELECTRICAL_UPGRADE" | "PLUMBING";
  /** Title-case label, e.g. "Commercial HVAC". */
  label: string;
  /** Lowercase scope noun used mid-sentence, e.g. "HVAC", "electrical", "plumbing". */
  noun: string;
  /** What the trade permit covers, for the "why early" copy. */
  permitName: string;
}

export const TRADES: TradeConfig[] = [
  {
    routeSlug: "commercial-hvac-leads",
    dbTrade: "COMMERCIAL_HVAC",
    label: "Commercial HVAC",
    noun: "HVAC",
    permitName: "mechanical (HVAC) permit",
  },
  {
    routeSlug: "commercial-electrical-leads",
    dbTrade: "ELECTRICAL_UPGRADE",
    label: "Commercial Electrical",
    noun: "electrical",
    permitName: "electrical permit",
  },
  {
    routeSlug: "commercial-plumbing-leads",
    dbTrade: "PLUMBING",
    label: "Commercial Plumbing",
    noun: "plumbing",
    permitName: "plumbing permit",
  },
];

export interface CityConfig {
  /** URL segment, e.g. "dallas". */
  slug: string;
  /** coverage_areas.jurisdiction / projects.jurisdiction key, e.g. "Dallas, TX". */
  jurisdiction: string;
  /** Display name, e.g. "Dallas". */
  name: string;
  metro: string;
  /** TRUE when the city publishes trade permits (so "no matching permit" is a real signal). */
  verifiesTradePermits: boolean;
  /** Unique, honest opening paragraph for this city + trade. Drives the per-page intro. */
  intro: (t: TradeConfig) => string;
  /** One-line data-source summary reused in the "data source" FAQ answer. */
  dataSource: (t: TradeConfig) => string;
}

// The five Collin County cities share one data source (Collin Central Appraisal
// District): no permit status, no separate trade permits. They differ only by
// name and local flavor — we don't manufacture fake coverage differences.
function collinCity(slug: string, name: string, flavor: string): CityConfig {
  return {
    slug,
    jurisdiction: `${name}, TX`,
    name,
    metro: "Dallas–Fort Worth",
    verifiesTradePermits: false,
    intro: (t) =>
      `${flavor} ${name}'s commercial building permits reach MinLane through the Collin Central Appraisal District — no permit status and no separate trade permits, and sometimes a few weeks behind the city's own records. Use the ${t.label.toLowerCase()} list as an early signal of active ${name} projects, then confirm the permit is live and the ${t.noun} scope is still open before you invest time in a bid.`,
    dataSource: (t) =>
      `${name} commercial building permits from the Collin Central Appraisal District (no status, no separate ${t.noun} permits), plus Texas TDLR pre-permit registrations. These records can lag the city, so verify before you bid.`,
  };
}

export const CITIES: CityConfig[] = [
  {
    slug: "dallas",
    jurisdiction: "Dallas, TX",
    name: "Dallas",
    metro: "Dallas–Fort Worth",
    verifiesTradePermits: true,
    intro: (t) =>
      `Dallas is the largest commercial construction market MinLane tracks. The city's open-data feed carries building permits alongside separate mechanical, electrical and plumbing permits, so we can flag a commercial building permit that has no matching ${t.noun} permit on record yet — usually the window before a ${t.label.toLowerCase()} subcontractor is locked in. Dallas records come without a permit status, so every lead here is one to verify against the official city record before you call.`,
    dataSource: (t) =>
      `Dallas city open-data building and ${t.noun} permit records, plus Texas TDLR pre-permit registrations. Dallas does not publish permit status, so each lead is marked for you to verify with the city.`,
  },
  {
    slug: "fort-worth",
    jurisdiction: "Fort Worth, TX",
    name: "Fort Worth",
    metro: "Dallas–Fort Worth",
    verifiesTradePermits: true,
    intro: (t) =>
      `Fort Worth has the cleanest permit data in our coverage: building and trade permits that include a status, so void, withdrawn and finaled permits never turn into noise. For ${t.label} that means a tighter list of jobs where a ${t.noun} permit genuinely has not been filed yet, with same-parcel checks that warn you when a permit at a nearby address may already cover the work.`,
    dataSource: (t) =>
      `Fort Worth city building and ${t.noun} permit records, which include a status, plus Texas TDLR pre-permit registrations. Void, withdrawn and finaled permits are filtered out automatically.`,
  },
  {
    slug: "houston",
    jurisdiction: "Houston, TX",
    name: "Houston",
    metro: "Houston",
    verifiesTradePermits: false,
    intro: (t) =>
      `Houston has no usable public city permit feed yet, so MinLane surfaces ${t.label} opportunities here straight from Texas (TDLR) project registrations — the earliest paper trail a commercial project leaves, often months before a city permit. That makes Houston a pre-permit, planning-stage signal: you reach a project before ${t.noun} scopes go out to bid, then confirm specifics directly with the project team.`,
    dataSource: (t) =>
      `Houston leads come from Texas TDLR pre-permit project registrations only — there is no reliable Houston city ${t.noun} permit feed yet, so we do not claim to know whether a trade permit has been filed.`,
  },
  {
    slug: "austin",
    jurisdiction: "Austin, TX",
    name: "Austin",
    metro: "Austin",
    verifiesTradePermits: true,
    intro: (t) =>
      `Austin's city open-data feed publishes building permits alongside separate mechanical, electrical and plumbing permits, so MinLane can flag a commercial building permit with no matching ${t.noun} permit on record. Austin permits carry no status, so each ${t.label} lead here is a starting point to confirm with the city before you commit time to a bid.`,
    dataSource: (t) =>
      `Austin city open-data building and ${t.noun} permit records, plus Texas TDLR pre-permit registrations. Austin does not publish permit status, so each lead is marked for you to verify with the city.`,
  },
  {
    slug: "san-antonio",
    jurisdiction: "San Antonio, TX",
    name: "San Antonio",
    metro: "San Antonio",
    verifiesTradePermits: true,
    intro: (t) =>
      `San Antonio's city open-data feed carries building permits alongside separate mechanical, electrical and plumbing permits, so MinLane can flag a commercial building permit with no matching ${t.noun} permit on record — a real sign the ${t.noun} scope may still be open. San Antonio permits don't include a status, so treat each ${t.label} lead as one to confirm with the city before you bid.`,
    dataSource: (t) =>
      `San Antonio city open-data building and ${t.noun} permit records, plus Texas TDLR pre-permit registrations. San Antonio does not publish permit status, so each lead is marked for you to verify with the city.`,
  },
  {
    slug: "el-paso",
    jurisdiction: "El Paso, TX",
    name: "El Paso",
    metro: "El Paso",
    verifiesTradePermits: false,
    intro: (t) =>
      `El Paso has no usable public city permit feed in MinLane yet, so ${t.label} leads here come from Texas (TDLR) project registrations — the earliest planning-stage record a commercial project leaves. It's a pre-permit head start: you reach El Paso projects before ${t.noun} work goes out to bid, then confirm the details directly with the owner or design firm.`,
    dataSource: (t) =>
      `El Paso leads come from Texas TDLR pre-permit project registrations only — there is no reliable El Paso city ${t.noun} permit feed yet, so we do not claim to know whether a trade permit has been filed.`,
  },
  {
    slug: "irving",
    jurisdiction: "Irving, TX",
    name: "Irving",
    metro: "Dallas–Fort Worth",
    verifiesTradePermits: false,
    intro: (t) =>
      `Irving sits inside the Dallas–Fort Worth metro but has no usable city permit feed in MinLane yet, so we surface ${t.label} opportunities from Texas (TDLR) project registrations instead. That makes Irving an early, planning-stage signal — useful for getting in front of a ${t.noun} scope before it reaches crowded DFW bid boards.`,
    dataSource: (t) =>
      `Irving leads come from Texas TDLR pre-permit project registrations only — there is no reliable Irving city ${t.noun} permit feed yet, so we do not claim to know whether a trade permit has been filed.`,
  },
  {
    slug: "arlington",
    jurisdiction: "Arlington, TX",
    name: "Arlington",
    metro: "Dallas–Fort Worth",
    verifiesTradePermits: false,
    intro: (t) =>
      `Arlington publishes commercial building permits with a status — so void and finaled permits are filtered out — but it does not publish separate HVAC, electrical or plumbing permits. For ${t.label} that means MinLane can tell you a commercial project is live and permitted, but not whether a ${t.noun} contractor is already signed, so every Arlington lead is a verify-first starting point.`,
    dataSource: (t) =>
      `Arlington commercial building permits, which include a status, plus Texas TDLR pre-permit registrations. Arlington does not publish separate ${t.noun} permits, so each lead is verify-first.`,
  },
  collinCity("plano", "Plano", "A major corporate-headquarters hub,"),
  collinCity("frisco", "Frisco", "One of the fastest-growing commercial markets in Collin County,"),
  collinCity("mckinney", "McKinney", "A fast-expanding North Texas county seat,"),
  collinCity("allen", "Allen", "A compact, retail- and office-heavy suburb,"),
  collinCity("richardson", "Richardson", "Home to the Telecom Corridor,"),
];

export function getCity(slug: string): CityConfig | undefined {
  return CITIES.find((c) => c.slug === slug);
}

export function getTrade(routeSlug: string): TradeConfig | undefined {
  return TRADES.find((t) => t.routeSlug === routeSlug);
}

export function getCityByJurisdiction(jurisdiction: string): CityConfig | undefined {
  return CITIES.find((c) => c.jurisdiction === jurisdiction);
}

/** Primary landing page (HVAC) for a covered city, or null if that city has no SEO page yet. */
export function cityLandingPath(jurisdiction: string): string | null {
  const city = getCityByJurisdiction(jurisdiction);
  return city ? cityTradePath(city, TRADES[0]) : null;
}

/** Every valid city × trade combination, for generateStaticParams and the sitemap. */
export function allCityTradeParams(): { city: string; trade: string }[] {
  return CITIES.flatMap((c) => TRADES.map((t) => ({ city: c.slug, trade: t.routeSlug })));
}

export function cityTradePath(city: CityConfig, trade: TradeConfig): string {
  return `/texas/${city.slug}/${trade.routeSlug}`;
}

export function cityTradeUrl(city: CityConfig, trade: TradeConfig): string {
  return `${SITE_URL}${cityTradePath(city, trade)}`;
}

export function cityTradeTitle(city: CityConfig, trade: TradeConfig): string {
  return `${trade.label} Leads in ${city.name}, TX | ${LEGAL.brand}`;
}

export function cityTradeDescription(city: CityConfig, trade: TradeConfig): string {
  return `${trade.label.replace("Commercial ", "Commercial ")} leads in ${city.name}, Texas from TDLR pre-permit filings and city permits. A daily 7 AM top-5 GC call list. Start a free ${TRIAL_DAYS}-day trial — no credit card.`;
}

export function cityTradeH1(city: CityConfig, trade: TradeConfig): string {
  return `${trade.label} Leads in ${city.name}, Texas`;
}

export interface Faq {
  q: string;
  a: string;
}

/** FAQ shared by the visible section and the FAQPage JSON-LD, so they can never drift apart. */
export function cityTradeFaq(city: CityConfig, trade: TradeConfig): Faq[] {
  return [
    {
      q: `Where do ${trade.label} leads in ${city.name} come from?`,
      a: city.dataSource(trade),
    },
    {
      q: `How fresh is the ${city.name} ${trade.noun} data?`,
      a: `We re-sync ${city.name} public records daily and send a top-5 call list every morning at 7:00 AM Central. Each lead shows the record's own filing date and the date it reached your feed, so you can judge how recent it is.`,
    },
    {
      q: `Are GC contacts included for ${city.name} ${trade.noun} jobs?`,
      a: `Leads are built from public records. Where a permit or TDLR registration names a company (owner, design firm, or permit contractor) we show it as a starting point — we do not collect personal names or phone numbers. GC contact details are unlocked inside the free ${TRIAL_DAYS}-day trial; verify every contact before you bid.`,
    },
    {
      q: `Can I cancel?`,
      a: `Yes. The ${TRIAL_DAYS}-day trial needs no credit card, and the $${PRICE_MONTHLY_USD}/month plan is month-to-month with one-click cancellation. If you do not subscribe, your account switches to the free Monday Radar instead of being charged.`,
    },
  ];
}
