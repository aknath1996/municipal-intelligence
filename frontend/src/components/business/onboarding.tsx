"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { BadgeCheck, Building2 } from "lucide-react";
import { AppError } from "@/lib/api-client";
import { useAccount, useCreateCompany, useVerifyLicense } from "@/lib/hooks";
import { PRICE_MONTHLY_USD, TRIAL_DAYS } from "@/lib/legal";
import { Account, CoverageCity, OnboardingSchema, Trade } from "@/lib/validators";
import { CityPicker } from "./city-picker";
import { ErrorState, ListSkeleton } from "./states";
import { TradePicker } from "./trade-picker";

const field =
  "block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600";
const label = "mb-1 block text-sm font-medium text-slate-800";
const hint = "mt-1 text-xs text-slate-500";

function parseZips(raw: string): string[] | undefined {
  const zips = raw.split(/[\s,;]+/).map((z) => z.trim()).filter(Boolean);
  return zips.length ? zips : undefined;
}

export function Onboarding({ coverage }: { coverage: CoverageCity[] }) {
  const account = useAccount();
  const notSetUp = account.error instanceof AppError && account.error.code === "NO_TENANT";

  if (account.isLoading) return <ListSkeleton rows={1} />;
  if (account.data) return <AlreadySetUp account={account.data} />;
  if (notSetUp) return <CompanyForm coverage={coverage} />;
  return <ErrorState error={account.error} onRetry={() => account.refetch()} />;
}

function CompanyForm({ coverage }: { coverage: CoverageCity[] }) {
  const router = useRouter();
  const create = useCreateCompany();
  const [trades, setTrades] = useState<Trade[]>([]);
  const [cities, setCities] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const input = {
      company_name: String(form.get("company_name") ?? ""),
      job_title: String(form.get("job_title") ?? ""),
      trades,
      cities: cities ?? undefined,
      zip_codes: parseZips(String(form.get("zip_codes") ?? "")),
      company_phone: String(form.get("company_phone") ?? ""),
      website: String(form.get("website") ?? ""),
      license_number: String(form.get("license_number") ?? ""),
      accept_terms: form.get("accept_terms") === "on",
    };
    const parsed = OnboardingSchema.safeParse(input);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Please check the form.");
      return;
    }
    setError(null);
    create.mutate(input as Parameters<typeof create.mutate>[0], { onSuccess: () => router.push("/feed") });
  };

  const serverError = create.error instanceof Error ? create.error.message : null;

  return (
    <form onSubmit={onSubmit} className="space-y-6 rounded-xl border border-slate-200 bg-white p-5 sm:p-8" noValidate>
      <div className="flex items-start gap-3">
        <Building2 aria-hidden className="mt-0.5 h-6 w-6 text-primary-600" />
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Tell us about your company</h2>
          <p className="text-sm text-slate-600">
            Takes a minute. Your {TRIAL_DAYS}-day free trial starts right away, no card needed. After that it&rsquo;s $
            {PRICE_MONTHLY_USD}/month if you choose to subscribe.
          </p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="company_name" className={label}>
            Company name <span className="text-red-700">*</span>
          </label>
          <input id="company_name" name="company_name" required autoComplete="organization" className={field} />
        </div>
        <div>
          <label htmlFor="job_title" className={label}>Your role</label>
          <input id="job_title" name="job_title" placeholder="Owner, estimator…" autoComplete="organization-title" className={field} />
        </div>
        <div>
          <label htmlFor="company_phone" className={label}>Company phone</label>
          <input id="company_phone" name="company_phone" type="tel" autoComplete="tel" className={field} />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="website" className={label}>Website</label>
          <input id="website" name="website" type="url" placeholder="https://" autoComplete="url" className={field} />
        </div>
      </div>

      <TradePicker selected={trades} onChange={setTrades} disabled={create.isPending} />

      {coverage.length > 1 && (
        <CityPicker coverage={coverage} selected={cities} onChange={setCities} disabled={create.isPending} />
      )}

      <div>
        <label htmlFor="zip_codes" className={label}>Service area ZIP codes</label>
        <input id="zip_codes" name="zip_codes" inputMode="numeric" placeholder="75201, 76102, 75240" className={field} />
        <p className={hint}>Optional. Leave blank to get leads anywhere in the cities you picked.</p>
      </div>

      <div>
        <label htmlFor="license_number" className={label}>
          TDLR contractor license number <span className="font-normal text-slate-500">(optional)</span>
        </label>
        <input id="license_number" name="license_number" placeholder="e.g. TACLA00012345C or 12345" className={field} />
        <p className={hint}>
          A/C or Electrical Contractor license. We check it against the state&rsquo;s public license records and add a
          Verified badge to your account.
        </p>
      </div>

      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" name="accept_terms" required className="mt-0.5 h-4 w-4 rounded border-slate-300" />
        <span>
          I agree to the{" "}
          <Link href="/terms" target="_blank" className="text-primary-700 underline">Terms of Service</Link> and{" "}
          <Link href="/privacy" target="_blank" className="text-primary-700 underline">Privacy Policy</Link>, and I am
          using MinLane for my business.
        </span>
      </label>

      {(error || serverError) && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error ?? serverError}</p>
      )}

      <button
        type="submit"
        disabled={create.isPending}
        className="w-full rounded-lg bg-primary-600 px-4 py-2.5 font-medium text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-offset-2 disabled:opacity-60 sm:w-auto"
      >
        {create.isPending ? "Setting up…" : `Start my ${TRIAL_DAYS}-day free trial`}
      </button>
    </form>
  );
}

function AlreadySetUp({ account }: { account: Account }) {
  const verify = useVerifyLicense();
  const [number, setNumber] = useState("");

  return (
    <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 sm:p-8">
      <p className="text-slate-800">
        <span className="font-semibold">{account.tenant_name}</span> is set up.{" "}
        <Link href="/feed" className="font-medium text-primary-700 underline">Go to My Leads</Link>
      </p>

      {account.license ? (
        <LicenseBadge license={account.license} />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (number.trim()) verify.mutate(number);
          }}
          className="space-y-2"
        >
          <label htmlFor="license" className={label}>Verify your TDLR contractor license</label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input id="license" value={number} onChange={(e) => setNumber(e.target.value)} placeholder="e.g. TACLA00012345C" className={field} />
            <button
              type="submit"
              disabled={verify.isPending || !number.trim()}
              className="shrink-0 rounded-lg bg-primary-600 px-4 py-2 text-sm font-medium text-white hover:bg-primary-700 disabled:opacity-60"
            >
              {verify.isPending ? "Checking…" : "Verify"}
            </button>
          </div>
          {verify.error && (
            <p role="alert" className="text-sm text-red-700">
              {verify.error instanceof Error ? verify.error.message : "Could not verify that license."}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

export function LicenseBadge({ license }: { license: NonNullable<Account["license"]> }) {
  return (
    <p className="inline-flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">
      <BadgeCheck aria-hidden className="h-4 w-4" />
      Verified TDLR {license.type} #{license.number}
      {license.business_name && ` · ${license.business_name}`}
    </p>
  );
}
