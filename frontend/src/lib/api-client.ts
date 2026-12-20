import { z } from "zod";
import { isNextFiveCandidate, NEXT_FIVE_LIMIT } from "./next-five";
import { outreachGuidance, recordAge } from "./priority";
import { SAMPLE_COVERAGE, SAMPLE_LEADS } from "./sample-data";
import { dfwDate } from "./today";
import {
  Account,
  AccountSchema,
  LEAD_VIEWS,
  LeadCounts,
  LeadCountsSchema,
  LeadFilters,
  LeadPage,
  LeadPageSchema,
  LeadProject,
  LeadStatus,
  OnboardingInput,
  OUTREACH_FILTER_LABELS,
  TRADES,
  Trade,
  VIEW_STATUSES,
} from "./validators";

export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public statusCode: number = 500
  ) {
    super(message);
    this.name = "AppError";
  }
}

export type DataSource = "sample" | "api";

export const dataSource: DataSource =
  process.env.NEXT_PUBLIC_DATA_SOURCE === "api" ? "api" : "sample";

export interface HydrateResult {
  cached: boolean;
  portal_status: string | null;
  contractor: string | null;
  applicant: string | null;
  record_url: string | null;
}

const HydrateResultSchema = z.object({
  cached: z.boolean(),
  portal_status: z.string().nullable(),
  contractor: z.string().nullable(),
  applicant: z.string().nullable(),
  record_url: z.string().nullable(),
});

export interface LeadsGateway {
  getAccount(): Promise<Account>;
  getLeads(filters?: LeadFilters): Promise<LeadPage>;
  getCounts(): Promise<LeadCounts>;
  updateTrades(trades: Trade[]): Promise<Account>;
  setServiceArea(cities: string[] | null): Promise<Account>;
  setStatus(projectId: string, status: LeadStatus): Promise<void>;
  setNote(projectId: string, note: string | null): Promise<void>;
  snooze(projectId: string, until: string | null): Promise<void>;
  hydrateLead(projectId: string): Promise<HydrateResult>;
  createCompany(input: OnboardingInput): Promise<Account>;
  verifyLicense(licenseNumber: string): Promise<Account>;
  setOutreachProfile(profile: string): Promise<Account>;
}

export function filterSampleLeads(
  leads: LeadProject[],
  trades: readonly Trade[],
  f: LeadFilters
): LeadProject[] {
  const q = f.q?.toLowerCase();
  const nextFive = f.preset === "next5";
  const statuses = nextFive || f.outreach ? VIEW_STATUSES.inbox : f.view ? VIEW_STATUSES[f.view] : null;
  const now = new Date();
  const matches = leads
    .map((p) => ({
      ...p,
      trades: p.trades.filter((t) => trades.includes(t.trade) && (!(nextFive || f.outreach) || !f.trade || t.trade === f.trade)),
    }))
    .filter((p) => p.trades.length > 0)
    .filter((p) => !statuses || statuses.includes(p.status))
    .filter((p) => !f.stage || p.stage === f.stage)
    .filter((p) => !f.trade || p.trades.some((t) => t.trade === f.trade))
    .filter((p) => !f.city || p.jurisdiction === f.city)
    .filter((p) => p.priority >= (f.minPriority ?? 0))
    .filter((p) => f.minAreaSqft === undefined || (p.area_sqft !== null && p.area_sqft >= f.minAreaSqft))
    .filter((p) => !f.sizeBand || p.size_band === f.sizeBand)
    .filter(
      (p) =>
        !q ||
        [p.title, p.address, ...p.evidence.map((e) => e.permit_number)]
          .join(" ")
          .toLowerCase()
          .includes(q)
    )
    .filter((p) => !nextFive || isNextFiveCandidate(p, now))
    .filter((p) => !f.outreach || outreachGuidance(p, recordAge(p.signal_date, now)).action === OUTREACH_FILTER_LABELS[f.outreach])
    .sort((a, b) =>
      (nextFive ? (recordAge(a.signal_date, now) ?? 0) - (recordAge(b.signal_date, now) ?? 0) : 0)
      || b.priority - a.priority
      || (nextFive ? (b.value_usd ?? -Infinity) - (a.value_usd ?? -Infinity) || a.project_id.localeCompare(b.project_id) : 0)
    );
  return nextFive ? matches.slice(0, NEXT_FIVE_LIMIT) : matches;
}

export class SampleGateway implements LeadsGateway {
  private trades: Trade[] = [...TRADES];
  private cities: string[] | null = null;
  private outreachProfile: string | null = null;
  private statuses = new Map<string, LeadStatus>();
  private statusTimes = new Map<string, string>();
  private notes = new Map<string, string>();
  private snoozes = new Map<string, string>();

  private leads(): LeadProject[] {
    return SAMPLE_LEADS.map((l) => ({
      ...l,
      status: this.statuses.get(l.project_id) ?? l.status,
      status_updated_at: this.statusTimes.get(l.project_id) ?? l.status_updated_at ?? null,
      note: this.notes.get(l.project_id) ?? l.note ?? null,
    })).filter(
      (l) => !this.cities || this.cities.includes(l.jurisdiction)
    );
  }

  async snooze(projectId: string, until: string | null): Promise<void> {
    if (!SAMPLE_LEADS.some((l) => l.project_id === projectId)) {
      throw new AppError("NOT_FOUND", "That job is not in your leads.", 404);
    }
    if (until) this.snoozes.set(projectId, until);
    else this.snoozes.delete(projectId);
  }

  async getAccount(): Promise<Account> {
    return {
      tenant_id: "sample",
      tenant_name: "Sample Company",
      trades: this.trades,
      cities: this.cities,
      coverage: SAMPLE_COVERAGE,
      min_priority: 0,
      plan_status: "TRIALING",
      trial_ends_at: new Date(Date.now() + 23 * 86_400_000).toISOString(),
      has_access: true,
      license: null,
      outreach_profile: this.outreachProfile,
    };
  }

  async setOutreachProfile(profile: string): Promise<Account> {
    this.outreachProfile = profile.trim() || null;
    return this.getAccount();
  }

  async createCompany(): Promise<Account> {
    throw new AppError("SAMPLE_MODE", "Company setup is not available in demo mode.", 400);
  }

  async verifyLicense(): Promise<Account> {
    throw new AppError("SAMPLE_MODE", "License verification is not available in demo mode.", 400);
  }

  async getLeads(f: LeadFilters = {}): Promise<LeadPage> {
    const today = dfwDate(new Date());
    const visible = f.snoozed === "hide"
      ? this.leads().filter((l) => (this.snoozes.get(l.project_id) ?? "") <= today)
      : this.leads();
    const all = filterSampleLeads(visible, this.trades, f);
    if (f.preset === "next5") return { projects: all, total: all.length };
    const offset = f.offset ?? 0;
    return { projects: all.slice(offset, offset + (f.limit ?? 25)), total: all.length };
  }

  async getCounts(): Promise<LeadCounts> {
    const leads = this.leads();
    const counts = {} as LeadCounts;
    for (const view of LEAD_VIEWS) {
      counts[view] = filterSampleLeads(leads, this.trades, { view }).length;
    }
    return counts;
  }

  async updateTrades(trades: Trade[]): Promise<Account> {
    if (trades.length === 0) throw new AppError("INVALID_INPUT", "Pick at least one trade", 400);
    this.trades = trades;
    return this.getAccount();
  }

  async setServiceArea(cities: string[] | null): Promise<Account> {
    if (cities?.some((c) => !SAMPLE_COVERAGE.some((s) => s.jurisdiction === c))) {
      throw new AppError("INVALID_INPUT", "unknown or unavailable city", 400);
    }
    this.cities = cities?.length ? cities : null;
    return this.getAccount();
  }

  async setStatus(projectId: string, status: LeadStatus): Promise<void> {
    if (!SAMPLE_LEADS.some((l) => l.project_id === projectId)) {
      throw new AppError("NOT_FOUND", "That job is not in your leads.", 404);
    }
    this.statuses.set(projectId, status);
    this.statusTimes.set(projectId, new Date().toISOString());
  }

  async setNote(projectId: string, note: string | null): Promise<void> {
    if (!SAMPLE_LEADS.some((l) => l.project_id === projectId)) {
      throw new AppError("NOT_FOUND", "That job is not in your leads.", 404);
    }
    if (note?.trim()) this.notes.set(projectId, note.trim());
    else this.notes.delete(projectId);
  }

  async hydrateLead(): Promise<HydrateResult> {
    return { cached: true, portal_status: null, contractor: null, applicant: null, record_url: null };
  }
}

class HttpGateway implements LeadsGateway {
  private baseURL = process.env.NEXT_PUBLIC_API_URL ?? "/api";
  private timeoutMs = parseInt(process.env.NEXT_PUBLIC_API_TIMEOUT ?? "30000", 10);

  private async request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(`${this.baseURL}${path}`, {
        ...init,
        signal: controller.signal,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", ...init?.headers },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new AppError(body.code ?? "API_ERROR", body.message ?? `HTTP ${res.status}`, res.status);
      }
      const parsed = schema.safeParse(await res.json());
      if (!parsed.success) {
        throw new AppError("SCHEMA_MISMATCH", "API response did not match the expected schema", 502);
      }
      return parsed.data;
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError("NETWORK_ERROR", err instanceof Error ? err.message : "Request failed");
    } finally {
      clearTimeout(timer);
    }
  }

  getAccount(): Promise<Account> {
    return this.request("/me", AccountSchema);
  }

  getLeads(filters: LeadFilters = {}): Promise<LeadPage> {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      if (v !== undefined && v !== "") params.set(k, String(v));
    }
    return this.request(`/leads?${params}`, LeadPageSchema);
  }

  getCounts(): Promise<LeadCounts> {
    return this.request("/leads/counts", LeadCountsSchema);
  }

  updateTrades(trades: Trade[]): Promise<Account> {
    return this.request("/subscription", AccountSchema, {
      method: "PUT",
      body: JSON.stringify({ trades }),
    });
  }

  setServiceArea(cities: string[] | null): Promise<Account> {
    return this.request("/service-area", AccountSchema, { method: "PUT", body: JSON.stringify({ cities }) });
  }

  hydrateLead(projectId: string): Promise<HydrateResult> {
    return this.request("/leads/hydrate", HydrateResultSchema, {
      method: "POST",
      body: JSON.stringify({ project_id: projectId }),
    });
  }

  async setNote(projectId: string, note: string | null): Promise<void> {
    await this.request("/leads/note", z.object({ project_id: z.string(), note: z.string().nullable() }), {
      method: "PUT",
      body: JSON.stringify({ project_id: projectId, note }),
    });
  }

  createCompany(input: OnboardingInput): Promise<Account> {
    return this.request("/onboarding", AccountSchema, { method: "POST", body: JSON.stringify(input) });
  }

  verifyLicense(licenseNumber: string): Promise<Account> {
    return this.request("/license", AccountSchema, {
      method: "POST",
      body: JSON.stringify({ license_number: licenseNumber }),
    });
  }

  setOutreachProfile(profile: string): Promise<Account> {
    return this.request("/outreach-profile", AccountSchema, {
      method: "PUT",
      body: JSON.stringify({ outreach_profile: profile }),
    });
  }

  async setStatus(projectId: string, status: LeadStatus): Promise<void> {
    await this.request("/leads/status", z.object({ status: z.string() }), {
      method: "PUT",
      body: JSON.stringify({ project_id: projectId, status }),
    });
  }

  async snooze(projectId: string, until: string | null): Promise<void> {
    await this.request("/leads/snooze", z.object({ project_id: z.string() }), {
      method: "PUT",
      body: JSON.stringify({ project_id: projectId, until }),
    });
  }
}

export const apiClient: LeadsGateway = dataSource === "api" ? new HttpGateway() : new SampleGateway();
