import { z } from "zod";
import { SAMPLE_LEADS } from "./sample-data";
import {
  Account,
  AccountSchema,
  LeadFilters,
  LeadPage,
  LeadPageSchema,
  LeadProject,
  TRADES,
  Trade,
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

export interface LeadsGateway {
  getAccount(): Promise<Account>;
  getLeads(filters?: LeadFilters): Promise<LeadPage>;
  updateTrades(trades: Trade[]): Promise<Account>;
}

export function filterSampleLeads(
  leads: LeadProject[],
  trades: readonly Trade[],
  f: LeadFilters
): LeadProject[] {
  const q = f.q?.toLowerCase();
  return leads
    .map((p) => ({ ...p, trades: p.trades.filter((t) => trades.includes(t.trade)) }))
    .filter((p) => p.trades.length > 0)
    .filter((p) => !f.stage || p.stage === f.stage)
    .filter((p) => !f.trade || p.trades.some((t) => t.trade === f.trade))
    .filter((p) => p.priority >= (f.minPriority ?? 0))
    .filter(
      (p) =>
        !q ||
        [p.title, p.address, ...p.evidence.map((e) => e.permit_number)]
          .join(" ")
          .toLowerCase()
          .includes(q)
    )
    .sort((a, b) => b.priority - a.priority);
}

export class SampleGateway implements LeadsGateway {
  private trades: Trade[] = [...TRADES];

  async getAccount(): Promise<Account> {
    return { tenant_id: "sample", tenant_name: "Sample Company", trades: this.trades, min_priority: 0 };
  }

  async getLeads(f: LeadFilters = {}): Promise<LeadPage> {
    const all = filterSampleLeads(SAMPLE_LEADS, this.trades, f);
    const offset = f.offset ?? 0;
    return { projects: all.slice(offset, offset + (f.limit ?? 25)), total: all.length };
  }

  async updateTrades(trades: Trade[]): Promise<Account> {
    if (trades.length === 0) throw new AppError("INVALID_INPUT", "Pick at least one trade", 400);
    this.trades = trades;
    return this.getAccount();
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

  updateTrades(trades: Trade[]): Promise<Account> {
    return this.request("/subscription", AccountSchema, {
      method: "PUT",
      body: JSON.stringify({ trades }),
    });
  }
}

export const apiClient: LeadsGateway = dataSource === "api" ? new HttpGateway() : new SampleGateway();
