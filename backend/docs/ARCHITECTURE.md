# Architecture Deep Dive

> **Scope note (updated 2026-12-05):** The **Current Architecture** section
> below describes what is built and running: Dallas + Fort Worth city permit
> feeds and TDLR TABS → address-based lead detection → Neon Postgres with
> row-level security → tenant lead delivery. New cities are added by config
> (see "Multi-city design"). Everything after "Original Architecture Plan" is the
> earlier Legistar/PDF design, kept as reference for future adapters. See
> [METRO_PIVOT.md](./METRO_PIVOT.md) for the pivot rationale.

---

# Current Architecture — Dallas–Fort Worth Permit Pipeline

## Component Overview

```
 City / State public data sources                 Our system (backend/)
 ─────────────────────────────────                ─────────────────────────────────────────
 Dallas OpenData (Socrata API)  ──HTTPS──┐
   dataset e7gq-4sah                     │   adapters/connectors/
 Fort Worth (ArcGIS FeatureServer) HTTPS─┤   http.py  PoliteHttpClient (shared: UA, 1 req/s,
   Development Permits layer             ├──▶          backoff, HTTPS-only)
 TDLR TABS (state agency web app) ─HTTPS─┘   dallas_opendata.py  arcgis_permits.py (config-driven)
   /TABS/Search/SearchProjects               tdlr_tabs.py (per-city location_city_id)
   /TABS/Search/Project/{number}                     │ PermitFiling (domain model)
                                                     ▼
                                             engine/address_normalizer.py  (join key)
                                             engine/permit_joiner.py       (Projects + TradeLeads)
                                                     │
                                                     ▼  municipal_ingest role
                                             persistence/repository.py ──▶ Neon Postgres
                                               batched upserts                (forced RLS)
                                               tenant lead assignment             │
                                                                                  ▼ municipal_app role
                                                                        frontend/ (Next.js) API routes
                                                                        /api/me /api/leads /api/subscription
                                                                        Clerk sign-in → verified email →
                                                                        app.current_user_id (RLS)
                                                                                  │
                                                                                  ▼
                                                                        Customer UI: My Leads, Browse,
                                                                        Daily digest preview
```

Entry points (`src/municipal_intel/cli.py`), configured by
`configs/cities/tx_dallas_metro.yaml`, in two independent stages:

- **Fetch** — `municipal-intel fetch-metro tx_dallas_metro`: pulls each
  source and stores what it returned, one source at a time. A source that
  fails (e.g. TDLR returning 503) is recorded in `source_fetch_status` and
  keeps its last successful data; the others still save. Each stored filing's
  `source_state` says whether its source returned it in that source's latest
  successful fetch (`IN_WINDOW`), looked it up by number for a saved or
  in-progress lead (`RECHECKED`), or didn't return it (NULL). Exit 2 if any
  source failed.
- **Build** — `municipal-intel build-leads tx_dallas_metro`: rebuilds
  projects, leads, scores, size bands, permit timing and tenant assignment
  from stored data only. It never calls a permit source, so a source outage
  can't block scoring or lead changes (geocoding map pins is best-effort).
  Only `IN_WINDOW` records raise leads. It warns when a source's last
  successful fetch is older than 36 hours, or a status is unrecognized.
- `municipal-intel run-metro tx_dallas_metro` runs fetch, then build (the
  build runs even if some sources failed; exit 2 reports that). Schedule
  this, and alert on a nonzero exit or any `WARNING:` line.

## Customer-Facing App (frontend/)

The customer app and its API are one Next.js deployment; there is no
separate API server. Python stays the daily ingestion worker.

| Route | Purpose | Data |
|---|---|---|
| `/feed` (My Leads) | One workspace: trades + cities, inbox tabs (Inbox / Saved / In progress / Closed / Not a fit), search + stage + trade + city filters, **List or Map** | `GET /api/me`, `GET /api/leads?view=&q=&stage=&trade=&city=&limit=&offset=`, `GET /api/leads/counts`, `PUT /api/leads/status`, `PUT /api/subscription`, `PUT /api/service-area` |
| `/permits` | Redirects to `/feed` (Browse was merged into My Leads) | — |
| `/digest` | Preview of the 7:00 AM email: top 10 untouched (Inbox) jobs scoring 80+ | `GET /api/leads?view=inbox&minPriority=80` |
| `/onboarding` | Self-serve company setup (name, role, trades, cities, service ZIPs, phone, website, optional TDLR license, Terms acceptance) → 30-day trial; later, add/verify a license | `POST /api/onboarding`, `POST /api/license`; city list from `municipal_public_coverage()` |
| `/` | Conversion home page: trial offer ("Start free 30-day trial", no card), live aggregate numbers, covered cities with open-job counts, sample lead, how it works, benefits, $184/month plan, FAQ, closing CTA, fixed mobile CTA. Signed-in visitors see "Go to my leads" | `municipal_public_stats()` (0006) and `municipal_public_coverage()` (0007): counts/totals only, cached 1 hour |

- **Self-serve onboarding and trial (migration 0005).** Sign-up (Clerk)
  stays minimal and redirects to `/onboarding`. `municipal_create_my_company()`
  (SECURITY DEFINER) allows one company per user, rejects duplicate company
  names, records the owner's Terms version and acceptance time, starts a
  30-day trial (`plan_status = TRIALING`, `trial_ends_at`), and assigns
  matching leads immediately. Lead data is readable only while
  `municipal_tenant_has_lead_access()` is true (ACTIVE, or TRIALING with a
  future `trial_ends_at`); this is enforced in the RLS policies for
  `tenant_trade_leads`, `trade_leads`, `projects` and `permits_and_filings`,
  and the API returns 402 `TRIAL_ENDED`. Companies created by internal ops
  (`municipal-intel upsert-tenant`) are ACTIVE.
- **Contractor license badge.** Optional. The server normalizes the number
  (`TACLA00012345C` → `12345`), looks it up in TDLR's public license list
  (data.texas.gov `7358-krk7`), accepts only an unexpired A/C Contractor or
  Electrical Contractor license, and stores type, number, business name and
  expiry via `municipal_set_my_license()`. A verified license can belong to
  only one company. The dataset's `owner_name` is never requested.
  Plumbing licenses (Texas State Board of Plumbing Examiners) are not yet
  verifiable.

- **One card per address.** `/api/leads` groups a project's trade leads;
  the card shows priority (backend 1–100), headline (the TDLR project name
  for registration leads, else the lead's own building permit title), value
  (or building size when Dallas leaves value blank), scope, the trades still
  open, and the public records (permit/registration numbers, statuses, dates,
  source links) as evidence.
- **Score and job size (migration 0013).** `_priority_score` = size + freshness
  + 10. Size (stated value, else area x $100/sq ft) is banded
  (`projects.size_band`): under $100K up to 45, $100K-$3M 50-60, $3M-$25M 45,
  $25M+ 30; freshness 30/15/5/0 at 10/30/90 days. A fresh $500K finish-out
  scores ~95, a fresh $296M hospital 70 (was 100). Each card offers an
  editable call opener from record facts plus the company's own
  `tenants.outreach_profile` (`municipal_set_my_outreach_profile()`), and
  Google/LinkedIn search links for named companies (nothing stored).
- **Record status and identity (migration 0011).** `engine/permit_status.py`
  decides which records can signal work: void, withdrawn, cancelled, denied
  or revoked records never count, and finaled/expired building permits and
  TDLR registrations marked Inspection Completed or Project Closed raise no leads. A cancelled
  trade permit doesn't count as that trade being on file, and cancelled
  records are left out of permit timing. `projects.signal_filing_id` stores
  the exact live building permit or registration the leads are based on;
  the card's date, status, contractor, address and ZIP come from that record
  only. An application the city lists as Incomplete Submittal, or a Dallas
  permit whose description carries a staff "DO NOT ISSUE/PROCESS" note
  (stored as status "Hold note in city record"; Dallas publishes no status
  field), still appears but is "Verify first" and is excluded from Call first
  and My Next 5. Cards say when a source (Dallas, the appraisal district)
  provides no status. Dallas cards are titled by the applicant's description
  with staff routing codes (QTEAM, ZO BC, MCR, DSST, meeting dates), hold
  notes and "ATTN" names removed. A TDLR
  registration that merely shares a city permit's street address is shown in
  its own "Texas registration at this address" box, never as the permit's
  title, scope, companies or schedule: the sources share no identifier.
- **Lead checks, history and rechecks (migration 0012).** The backend is the
  single source of truth for why a lead must be verified:
  `projects.signal_check` is `INCOMPLETE`, `CITY_HOLD`, `MISSING_STATUS`
  (a building permit with no published status),
  `UNRECOGNIZED_STATUS` (a status not listed in `permit_status.py`; unknown
  statuses fail closed and the build prints a WARNING naming them),
  `CLOSED`, or `UNCONFIRMED` (the source didn't return the lead's record in
  its latest successful fetch). Closed records cannot raise new leads. Other checks, or a
  same-parcel trade permit, mean "Verify first" and keep the lead out of Call first and My Next 5.
  Manually verified closures (migration 0016) are stored by exact filing ID with the official
  record URL and verification time. Source refreshes do not overwrite them, and the build uses
  the verified status without making portal requests. Each build uses **every
  stored filing** for the configured cities, so an address is never rebuilt
  from a partial set of records; only records whose source returned them in
  its latest successful window fetch can raise leads. During the fetch stage, projects a company has Saved
  or is working (Contacted/Bidding), read through
  `municipal_tracked_project_ids()` (project ids only; the ingestion role
  still can't read tenant data), have their building permit/registration
  rechecked by number (`recheck()` on the Dallas, ArcGIS and TDLR
  connectors; appraisal-district records have no status to recheck).
- **Address matching.** Records join by normalized street address (suites
  dropped). A trade permit filed at an address without its street suffix
  counts for the city's only suffixed spelling of it and vice versa ("3102
  Oak Lawn" / "3102 Oak Lawn Ave"; this closed 2 Fort Worth plumbing leads
  on 2026-12-06), but
  each spelling keeps its own project so project ids (and companies' saved
  jobs) never move; different suffixes never match. Cards show how
  many other live building permits share the address
  (`projects.other_building_permits`). Fort Worth records carry
  `parcel_key` (legal description|block|lot, only when all present); a
  trade permit for the lead's trade filed on the same parcel under another
  address is stored on the lead (`trade_leads.same_parcel_permit`), not
  assumed to be a match. Customer-facing summary of all limitations:
  `frontend/src/app/data-limitations/page.tsx` (`/data-limitations`).
- **Work leads like an inbox.** Each job has a per-company status
  (`tenant_project_status`, migration 0004): Save, Not a fit, Contacted,
  Bidding, Won, Lost, or back to Inbox; every change offers Undo. The Inbox
  shows only still-open jobs; worked jobs keep their history even after a
  trade permit is filed. A "New" badge marks untouched jobs for 3 days after
  they first reach the company.
- **Outreach guidance.** Cards distinguish record age from when the lead was
  added to the feed. For a missing-permit lead, the next step uses the
  earliest typical timing among the listed trades **in that job's city**.
  The pipeline measures this every run into `trade_permit_timing` (only
  where ≥ 20 jobs exist), and `/api/leads` attaches it per lead. Only
  Dallas uses the Dallas fallback in `frontend/src/lib/priority.ts`.
  Measured 2026-12-05 (median /
  75th percentile, days): Dallas Electrical 17/42, Plumbing 22/47, HVAC
  26/52; Fort Worth Electrical 42/66, Plumbing 46/70, HVAC 72/86 (Fort
  Worth dates building permits by *file* date; Dallas publishes an
  `issued_date`, but 37 of 62 active Dallas leads with a dated Q-Team review
  meeting (2026-12-06) list that meeting *after* the `issued_date`, so treat
  it as a record date, not proof of issuance).
  Call first through the median, verify through the 75th percentile, and
  deprioritize after it. Without enough data, verify first; for TDLR
  registrations, research first. None of these implies a bid deadline.
- **Map.** MapLibre GL with OpenFreeMap tiles (free, no key, no cookies;
  OpenStreetMap attribution shown). Coordinates come from the pipeline's
  US Census geocoding step. MapLibre's worker is copied to
  `public/maplibre/` before every dev/build (`scripts/copy-maplibre-worker.mjs`).
- **Identity.** Route handlers call Clerk server-side and use the user's
  *verified* primary email (lowercased) as `app.current_user_id`, inside a
  transaction on the `municipal_app` role. Membership is created with
  `municipal-intel upsert-tenant --user-id <email>`. Identity is never read
  from the request.
- **Writes.** `municipal_app` has no table write grants. Changing trades
  calls `municipal_update_my_subscription()` (migration 0003); changing a
  job's status calls `municipal_set_project_status()` (migration 0004).
  Both are `SECURITY DEFINER` functions that re-check membership; the
  status function also requires the job to be assigned to that company.
- **Fail closed.** No sign-in → 401; signed in but not a member → 403
  `NO_TENANT`; Clerk not configured → 503. Pages `/feed`, `/permits`,
  `/digest` require sign-in when `NEXT_PUBLIC_DATA_SOURCE=api`.
- **Secrets.** `DATABASE_URL` is server-only (`src/server/*` imports
  `server-only`), must be the `municipal_app` role with `sslmode=require`,
  and lives in git-ignored `.env.local`.

## Data Flow

1. **Fetch** — each `permit_sources` entry in the config runs its connector:
   - Dallas OpenData: commercial permits for the last 180 days, queried one
     month at a time (the `issued_date` column is text), paged 5,000 rows.
     Base building permits must be ≥ $100K; Dallas leaves `value` blank on
     ~99% of them (361 of 364 in Nov 2026), so without a value they must be
     ≥ 2,500 sq ft (`area`). For ranking only, size stands in for value at
     $100/sq ft; that estimate is never displayed.
   - TDLR TABS: registrations for each city (TABS `LocationCity` id per
     config entry: Dallas 415, Fort Worth 606) for the last 90 days,
     ≥ $100K; detail pages are fetched only for registrations not already
     stored.
   - Fort Worth (`arcgis_permits` connector): Commercial Building Permit +
     Mechanical/Electrical/Plumbing rows for the last 180 days, paged 1,000.
     Rows repeat per status change and one permit can cover several
     addresses, so the newest row per (permit, address) is kept. Trade
     permits are kept only at addresses with a commercial building permit
     (residential trade work is never stored). "FOR REVIEW ONLY"
     placeholder addresses are skipped.
   - **Fault isolation:** each source declares its `jurisdiction`. If any
     source for a city fails, that whole city is left out of the run (its
     existing leads stay untouched) while other cities still update; the
     command then exits 2 so the scheduler alerts.
2. **Normalize** — `normalize_address()` turns every street address into a
   deterministic join key (suite/"Space N" units removed, suffixes and
   directionals canonicalized, exactly repeated addresses collapsed).
3. **Join** — `join_permits_into_projects()` groups filings by (city, key)
   into one `Project` per address per city (the same street address can
   exist in several cities) and raises `TradeLead`s for HVAC, electrical and
   plumbing:
   - `MISSING_TRADE_PERMIT` — city building permit 5–180 days old with no
     matching trade permit filed since.
   - `EARLY_TDLR_REGISTRATION` — TDLR registration with no city building
     permit yet. Lead ids are shared, so a lead advances stage in place.
   Priority (1–100) is deterministic: project value + freshness.
4. **Persist** — chunked `INSERT … ON CONFLICT DO UPDATE` (re-runs are
   idempotent); leads not re-raised for a city in this run are deactivated
   (only for cities that fetched successfully). `coverage_areas` records
   each city and when it last updated; `trade_permit_timing` is recomputed.
5. **Deliver** — `assign_leads_to_tenants()` links active leads to each
   tenant whose subscription (trades, optional cities, optional ZIPs, min
   priority) matches, and unlinks leads that stop matching. The same rule
   runs in SQL (`municipal_update_my_subscription()`) when a customer
   changes settings; keep the two in sync.
6. **Geocode** — job addresses with active leads that were never geocoded
   are sent to the US Census batch geocoder (free, no key, 1,000 per
   request through `PoliteHttpClient`); matched and unmatched attempts are
   both recorded so nothing is retried daily. A geocoding failure only
   warns: leads are already saved.

## Data Sources

| Source | Access method | Volume per run | Auth | Notes |
|---|---|---|---|---|
| Dallas OpenData — Building Permits (`e7gq-4sah`) | Socrata SODA JSON API (official public API) | ~8 requests (month windows × pages) | Optional free app token (`SOCRATA_APP_TOKEN`) | City of Dallas only, not other Dallas County cities |
| Fort Worth — Development Permits (ArcGIS FeatureServer `CFW_Open_Data_Development_Permits_View/0`, [data.fortworthtexas.gov](https://data.fortworthtexas.gov/)) | Official ArcGIS REST query API | ~22 pages of 1,000 (~30 s) | None | Updated daily; separate Mechanical/Electrical/Plumbing permits. Item license terms not yet reviewed |
| Arlington — Issued Permits (ArcGIS `OD_Property/MapServer/1`) | Official ArcGIS REST query API | 1 page | None | Commercial (`CP`) permits only; no trade permits; no ZIP |
| Collin CAD — Building Permits (data.texas.gov `82ee-gbj5`) | Socrata SODA API | 1 page | Optional app token | Plano, Frisco, McKinney, Allen, Richardson; appraisal-district copy 1–2 months late; owner and builder fields never read |
| TDLR TABS project registrations | Public search JSON endpoint used by TDLR's own search page + public HTML detail pages | ~4 search pages per city + detail pages for *new* registrations only (typically < 10/day per city) | None | No official API; endpoint verified 2026-12-05 and may change without notice |
| US Census Geocoder (`geocoding.geo.census.gov`) | Official public batch API | 1 request per 1,000 *new* job addresses (typically 1/day) | None | Coordinates for the map only |
| TDLR license list (data.texas.gov `7358-krk7`) | Socrata SODA API, called by the app server | 1 request per license a customer chooses to verify | None | Contractor verification badge only |

## Multi-city design (adding a city)

A city is **data, not code**. Everything that differs per city lives in a
`permit_sources` entry in `configs/cities/tx_dallas_metro.yaml`:

1. **Verify the feed live first** (no guessing): an official machine-readable
   feed (Socrata or ArcGIS), updated at least daily, with **separate trade
   permits** (mechanical/electrical/plumbing). Without trade permits the
   missing-trade-permit method cannot work. Bulk discovery always comes from
   official open-data feeds; targeted, rate-limited portal hydration
   (`hydrate-permits`, migration 0017) is restricted to qualified commercial
   building permits only (cached in Neon `permit_hydration` and `contractors`,
   business names/status only, no personal PII), while official Accela API
   access remains the preferred long-term upgrade.
2. Add an `arcgis_permits` entry: `layer_url`, `dataset_page`, `city`,
   `fields` (permit number, type, date, address or address parts, ZIP,
   value, area, status, status_date, description parts), exact
   `building_types`, exact `trade_types`, placeholder-address patterns.
   Add a `tdlr_tabs` entry with the city's TABS `LocationCity` id (from the
   `<option>` list on `https://www.tdlr.texas.gov/TABS/Search`).
3. Dry-run the connector and join (no DB writes) and check: duplicate
   filing ids = 0, lead count sane, sample addresses real.
4. Run `run-metro` (or `fetch-metro`, then `build-leads`). The city appears in `coverage_areas`, in the home-page
   city list, the onboarding/settings city picker and the workspace city
   filter automatically, and its bid-window timing is measured once it has
   ≥ 20 jobs per trade.

Customers choose cities in `tenant_subscriptions.jurisdictions` (JSON list;
NULL = all covered cities, including future ones) through
`municipal_set_my_service_area()`, which rejects cities that aren't live.

**DFW feed survey (verified live 2026-12-05):**

| City | Feed | Status |
|---|---|---|
| Dallas | Socrata `e7gq-4sah` | **Live**, verified trade permits |
| Fort Worth | ArcGIS Development Permits | **Live**, verified trade permits |
| Arlington | ArcGIS `OD_Property/MapServer/1` (daily) | **Live**, `trade_permits: false` (commercial permits only) |
| Plano, Frisco, McKinney, Allen, Richardson (Collin County parts) | Collin CAD permits, data.texas.gov `82ee-gbj5` (`socrata_permits`) | **Live**, `trade_permits: false`; appraisal-district copy, 1–2 months late |
| Denton | Monthly XLSX (CKAN) | Monthly; has trade permits (`E COMM HVAC SYSTEM`, `PLUMBING`, `ELECTRICAL`) — not built |
| Irving | ArcGIS commercial permits | Stale (ends 2025-02-28); has trade permits; re-check |
| Garland, Carrollton, Grand Prairie, Lewisville, Mesquite | none found | — |

**Cities whose sources don't include trade permits** (`trade_permits: false` on the source,
`coverage_areas.verifies_trade_permits = FALSE`, migration 0008): their
building permits raise `NEW_COMMERCIAL_PERMIT` leads ("trade status
unknown") for every watched trade, scored `UNVERIFIED_TRADE_PENALTY` (15)
below an otherwise equivalent lead backed by a trade-record check, with no
bid timer. The UI marks these cities with an asterisk and explains which
records are missing from our sources.
TDLR early-stage leads work the same in every city. TABS city ids: Dallas
415, Fort Worth 606, Arlington 62, Plano 1362, Frisco 623, McKinney 1107,
Allen 27, Richardson 1453. Sources may list several cities with
`jurisdictions:` (Collin CAD); a failure skips all of them.

## External Source Access Policy

Goal: be a well-behaved, identifiable consumer so public agencies never
need to throttle or block us. All rules are enforced in code by
`adapters/connectors/http.py` (`PoliteHttpClient`), which **every connector
must use**.

| Practice | How we comply | Why |
|---|---|---|
| Identify ourselves | `User-Agent: MunicipalIntelligence/0.1 (+https://minlane.com; contact: admin@minlane.com)`; contact overridable via `HTTP_CONTACT_EMAIL` | Anonymous library user agents (`python-httpx`) look like abusive bots; a contact lets an operator email us instead of blocking us |
| Respect crawl rate | Max **1 request/second per source**, strictly sequential (no parallel requests) | Dallas OpenData `robots.txt` sets `Crawl-delay: 1`; TDLR sets none, so we apply the same pace to a state web app |
| Respect robots.txt | Checked 2026-12-05: Dallas allows `/resource/`; TDLR disallows only `/ithelp/` and `*.csv` — we use neither | Re-check whenever a source is added or changes |
| Back off when asked | On 429/500/502/503/504 or network errors: honour `Retry-After`, else exponential backoff (2s, 4s, 8s, 16s; cap 120s), max 4 retries, then fail the run loudly | Hammering a struggling server is the fastest way to get blocked |
| Use official APIs/tokens | Socrata SODA API with `X-App-Token` header when `SOCRATA_APP_TOKEN` is set | Socrata throttles token-less traffic from a shared per-IP pool; a token gives us our own quota and makes us attributable |
| Fetch only what changed | TDLR detail pages cached in our database (a registration's location never changes) — ~320 page loads/run reduced to only new registrations; Dallas uses date-window queries, not full-dataset dumps | Minimizes load on agency servers |
| Transport security | HTTPS only (plain HTTP is refused in code), TLS certificate verification on (httpx default), 30s timeouts | Integrity of public data; no hanging connections against agency servers |
| Secrets | Socrata token sent only as a header over HTTPS, read from `backend/.env` (git-ignored), never logged or put in URLs | Tokens in URLs leak into server/proxy logs |
| Data minimization | From TDLR we store address, cost, size, scope and status only; contact names, phone numbers and RAS details on detail pages are **not** ingested | Avoid collecting personal data we don't need |
| Run schedule | Run once per day, off-peak (recommended 2–5 AM Central). Never in tight loops | Permits update daily; more frequent runs add load without new data |
| Failure behavior | A source failure stops the run before any database write (no partial data) | Fail loudly; never fabricate or half-save |

**Adding a new city/state source — required checklist**

1. Prefer an official API or open-data portal over HTML pages.
2. Read the source's `robots.txt` and terms of use; record the result in
   the table above.
3. Use `PoliteHttpClient` (never a bare `httpx.Client`); keep
   `min_interval_seconds ≥ 1.0` unless the source documents a higher limit.
4. Query incrementally (date windows, caching), never full re-downloads.
5. Ingest only the fields needed for leads; skip personal contact data.
6. Add unit tests with recorded responses — tests never call live servers.

## Legal & Compliance

*Operational summary, not legal advice. The Terms of Service and Privacy
Policy (`frontend/src/app/terms`, `frontend/src/app/privacy`, details in
`frontend/src/lib/legal.ts`) are drafts pending review by a Texas business
attorney.*

| Topic | Position / control | Verified |
|---|---|---|
| Business model | B2B subscription over public government records, the same model as Dodge Construction Network / ConstructConnect. | — |
| Copyright | We republish **facts** (addresses, dates, permit types, values), which are not copyrightable. TDLR's copyright statement claims only its logos. Texas records are not automatically public domain, so we do not copy pages wholesale. | TDLR policy page, 2026-12-05 |
| Dallas OpenData Terms of Use | Use of the data is acceptance of the City's Terms of Use: data is "as is", no IP rights granted, and **the user indemnifies the City** for claims arising from its use, including derivative works. Our Terms therefore disclaim warranties, require customers to verify, prohibit implying government endorsement, and make customers indemnify us. | Terms of Use, 2026-12-05 |
| Automated access | See External Source Access Policy (official API + token, ≤1 req/s, caching, backoff, identifying User-Agent). Texas Penal Code ch. 33 concerns unauthorized access; we only read public pages. | robots.txt, 2026-12-05 |
| Texas Data Broker Act (Bus. & Com. Code ch. 509) | Applies to *personal data*; "publicly available information … lawfully made available through government records" is excluded. We keep exposure minimal anyway: TDLR personal contacts are never ingested, Dallas `contractor` keeps the **business name only** (`business_name_only()`; street address and phone stripped), city-permit **owner names are never read**, and trade permits at addresses without a commercial building permit (i.e. homes) are **never stored**. | Statute text, 2026-12-05 |
| User privacy | Only sign-in cookies; no ad/tracking cookies; map tiles set no cookies; we do not sell personal information. Providers: Clerk, Vercel, Neon (Stripe when billing launches). | — |
| Notices | Footer and lead-card evidence carry the data disclaimer (not affiliated with any city or TDLR; verify before bidding). Corrections and removal requests: admin@minlane.com. | — |
| Consent | Clerk's required legal-consent checkbox is **enabled** on sign-up (Terms `https://minlane.com/terms`, Privacy `https://minlane.com/privacy`; Clerk records acceptance per user). Company setup also requires agreeing again, and stores the owner's Terms version and acceptance time on `tenant_memberships`. | Enabled 2026-12-05 |
| Business-only accounts | Any real email is allowed (small contractors use Gmail/Outlook). Clerk Protect: **Block disposable email addresses** and **Block email subaddresses** are enabled (Dashboard → Monitoring → Protect → Protections). Every account must set up a company before seeing leads; an optional TDLR license check adds a Verified badge. | Enabled 2026-12-05 |

**Open items before charging customers:** form the legal entity (LLC) and
set `LEGAL.entity`; open Stripe in its name; confirm Texas sales tax on
data-processing services (generally 80% of the price is taxable) with a CPA
and enable Stripe Tax; attorney review of Terms/Privacy; consider E&O
insurance. **Before the email digest:** a physical mailing address and an
unsubscribe link (CAN-SPAM).

## Database & Security (Neon Postgres)

- Dedicated Neon project **MunicipalIntelligence** (separate from ProjectAsha).
- Three roles:
  - `neondb_owner` — migrations only; never in `.env` or app code.
  - `municipal_ingest` — pipeline/internal ops: writes shared permit,
    project and lead data; manages tenants, subscriptions and assignments.
  - `municipal_app` — customer-facing: **read-only**, and every table has
    **forced row-level security**. A customer sees a lead only if it is
    linked to a tenant they belong to. The app must set
    `app.current_user_id` (transaction-local) from a verified server-side
    login before querying; with no identity, every query returns zero rows.
- App roles are created with Neon CLI `--access` flags so they never
  inherit `neon_superuser`; migrations refuse to run if they do.
- Neon's default table grants are revoked so new tables are private until a
  migration explicitly grants access.
- Migrations: `migrations/0001_initial_schema_and_rls.sql`,
  `migrations/0002_tenant_subscriptions_and_lead_stage.sql`,
  `migrations/0003_ui_subscription_and_project_name.sql`,
  `migrations/0004_lead_status_and_geocoding.sql`,
  `migrations/0005_self_serve_company_and_trial.sql`,
  `migrations/0006_public_stats.sql`,
  `migrations/0007_multi_city.sql` (coverage_areas, trade_permit_timing,
  subscription cities, `municipal_set_my_service_area()`,
  `municipal_public_coverage()`),
  `migrations/0008_unverified_trade_cities.sql` (`NEW_COMMERCIAL_PERMIT`
  stage, `coverage_areas.verifies_trade_permits`); isolation is
  verified by `migrations/verify_rls.sql` (rolled back after the check).
- All connections use `sslmode=require`.

## Operations

### Hosting and deployment (Vercel)

| Item | Value |
|---|---|
| Vercel project | `municipal-intelligence` (team `minlane`), root directory `frontend/`, Next.js, Node 24.x |
| Production domain | **minlane.com**; `www.minlane.com` → 308 redirect to minlane.com (DNS at Cloudflare) |
| Previous app | `trueset` project, still deployed at `trueset-xi.vercel.app` (no custom domain since 2026-12-05) |
| Production env | Clerk **live** keys (`clerk.minlane.com`), `DATABASE_URL` = `municipal_app` role (stored as Vercel *sensitive*, write-only), `NEXT_PUBLIC_DATA_SOURCE=api` |
| Upload filter | `.vercelignore` excludes `backend/`, every `.env*` (except examples), build output |
| Deploy | Automatic on every push to `main` (GitHub `aknath1996/municipal-intelligence` connected 2026-12-05); manual fallback: `npx vercel deploy --prod` from the repo root |

Rollback to trueset (moves both domains back in one step each):

```bash
npx vercel domains add minlane.com trueset --force
npx vercel domains add www.minlane.com trueset --force
```

Clerk production keys only work on minlane.com; local development uses the
Clerk **Development** instance keys (`pk_test_`/`sk_test_`) in
`frontend/.env.local`.

### Commands

Before deploying the project-party card, apply `migrations/0009_tdlr_project_parties.sql`.
The next metro ingestion refreshes older TDLR details in the configured lookback
once, at the existing request pace. Expect this run to take longer than normal.
The worker stores organization names from the Owner and Design Firm fields only
when the label resembles an organization; it does not store personal contacts
or phone numbers. No role is inferred to be a GC or a verified bid contact.

Apply `migrations/0010_tdlr_planned_schedule.sql` before deploying planned
construction dates. The next metro run refreshes registrations within the
configured lookback that have not been checked for dates. An empty schedule
means the detail page was checked but did not provide usable dates.

Apply `migrations/0011_project_signal_filing.sql`, then run the metro ingestion
before deploying the frontend that reads `projects.signal_filing_id`. Until a
project is re-ingested the column is NULL and the card falls back to matching
the building permit date.

Apply `migrations/0012_lead_checks_and_tracked_rechecks.sql` (as the owner
role), then run the metro ingestion, then deploy the frontend that reads
`signal_check`, `other_building_permits` and `same_parcel_permit`. The first
run after it fetches Fort Worth trade permits on building parcels and
rechecks every saved/in-progress lead outside the window (TDLR rechecks are
one detail page per registration, at one request per second).

Apply `migrations/0013_size_band_and_outreach_profile.sql`, then run the metro
ingestion (recomputes every score and size band), then deploy the frontend
that reads `size_band` and `outreach_profile`.

Apply `migrations/0014_separate_fetch_and_build.sql` before running the split
pipeline. It adds `permits_and_filings.source_state` (backfilled from the last
combined run: rows each source re-saved in it, verified 2026-12-06 to match
that run's row counts exactly) and `source_fetch_status`.
| Task | Command |
|---|---|
| Daily ingestion + lead assignment (fetch, then build) | `municipal-intel run-metro tx_dallas_metro` |
| Fetch sources only | `municipal-intel fetch-metro tx_dallas_metro` |
| Rebuild leads/scores from stored data only (no source calls) | `municipal-intel build-leads tx_dallas_metro` |
| Add/update a customer | `municipal-intel upsert-tenant --name ... --user-id ... --trades ...` |
| See exactly what a customer sees (via RLS) | `municipal-intel tenant-leads --tenant-id ... --user-id ...` |
| Internal view of all leads | `municipal-intel leads --min-priority 50` |

Last verified run (2026-12-05, after the Dallas size fix): 9,462 filings,
3,330 projects, 1,566 active leads on 613 jobs (1,123 missing-trade-permit
on 462 jobs, 443 early-stage TDLR); 516 of 613 jobs geocoded; ~72s.

---

# Original Architecture Plan (Legistar/PDF flow — reference)

## Hexagonal Architecture (Ports & Adapters)

This project uses **Hexagonal Architecture** to decouple business logic from infrastructure concerns.

### Core Principle

```
┌─────────────────────────────────────────────────┐
│                 DOMAIN LAYER                     │
│  (models.py, ports.py)                          │
│  ✅ ZERO external framework imports             │
│  ✅ ZERO database imports                       │
│  ✅ ZERO HTTP client imports                    │
└─────────────────────────────────────────────────┘
         ▲                               ▲
         │                               │
         │ Ports (Protocol interfaces)   │
         │                               │
         │                               │
┌────────┴───────────┐          ┌────────┴───────────┐
│   ENGINE LAYER     │          │  ADAPTER LAYER     │
│ (pipeline.py,      │          │ (storage/, connec- │
│  scorer.py)        │          │  tors/, extractors/│
│                    │          │  enrichers/,       │
│ ✅ Orchestration   │          │  notifiers/)       │
│ ✅ Scoring logic   │          │                    │
│ ✅ Cost tracking   │          │ ✅ Implementations │
└────────┬───────────┘          └────────┬───────────┘
         │                               │
         └───────────┬───────────────────┘
                     │
         ┌───────────▼───────────┐
         │  PERSISTENCE LAYER    │
         │  (SQLite/PostgreSQL)  │
         └───────────────────────┘
```

### Why This Matters

**Problem:** Most SaaS projects couple business logic to frameworks:
```python
# BAD: Business logic mixed with infrastructure
from fastapi import FastAPI
from sqlalchemy import Column, String

class Project:
    name = Column(String)  # Can't use without database
    
    def score(self):
        # Can't test without FastAPI/DB running
        return self.acreage * 10
```

**Solution:** Pure business logic, infrastructure as plugins:
```python
# GOOD: Business logic pure, infrastructure swappable
class ExtractedProject(BaseModel):
    name: str
    acreage: Optional[float]
    
def score_project(project: ExtractedProject) -> float:
    # Can test without any infrastructure
    return project.acreage * 10 if project.acreage else 0

# Swap implementations by changing this one line:
artifact_store = LocalDiskStore()  # or R2ObjectStore()
```

---

## Layer Responsibilities

### 1. Domain Layer (`src/municipal_intel/domain/`)

**Responsibility:** Pure business logic, data validation

**Files:**
- `models.py` — Pydantic v2 schemas (RawArtifact, ExtractedProject, etc.)
- `ports.py` — Protocol interfaces (ArtifactStore, PortalConnector, etc.)
- `errors.py` — Custom exceptions

**Rules:**
- ✅ Pydantic BaseModel
- ✅ Python built-ins (list, dict, str, int, float, datetime)
- ❌ No `import sqlalchemy`
- ❌ No `import httpx`
- ❌ No `import anthropic`
- ❌ No framework imports (FastAPI, Django, etc.)

**Example:**
```python
# domain/models.py
class ExtractedProject(BaseModel):
    case_or_permit_id: str
    verbatim_quote: str  # Anti-hallucination
    source_url: str
    source_page_numbers: list[int]
    confidence_score: float
```

### 2. Engine Layer (`src/municipal_intel/engine/`)

**Responsibility:** Orchestration, scoring, cost tracking

**Files:**
- `pipeline.py` — State machine (FETCHED → TRIAGED → EXTRACTED → etc.)
- `base_scorer.py` — Deterministic scoring (global relevance)
- `subscriber_scorer.py` — Personalized scoring (per subscriber)
- `cost_tracker.py` — LLM spend tracking + budget enforcement

**Rules:**
- ✅ Depends on domain/ (models, ports)
- ✅ Calls adapter implementations (via protocol interfaces)
- ❌ No direct database imports
- ❌ No hardcoded configuration

**Example:**
```python
# engine/pipeline.py
class Pipeline:
    def __init__(self, store: ArtifactStore, extractor: DocumentExtractor):
        self.store = store
        self.extractor = extractor
    
    async def process(self, artifact: RawArtifact) -> ExtractedProject:
        # State machine: FETCHED → TRIAGED → EXTRACTED
        artifact.state = "TRIAGED"
        pages = await self.extractor.triage_pages(artifact)
        
        artifact.state = "EXTRACTED"
        project = await self.extractor.extract_project(artifact, pages)
        return project
```

### 3. Adapter Layer (`src/municipal_intel/adapters/`)

**Responsibility:** Concrete implementations of ports

**Sub-directories:**
- `storage/` — ArtifactStore implementations (LocalDiskStore, R2ObjectStore)
- `connectors/` — PortalConnector implementations (LegistarConnector, WebAgendaConnector)
- `extractors/` — DocumentExtractor implementations (PageTriageFilter, LLMExtractor)
- `enrichers/` — EntityEnricher implementations (TxCadSosEnricher, NullEnricher)
- `notifiers/` — AlertNotifier implementations (HtmlFileNotifier, ResendEmailNotifier)

**Rules:**
- ✅ Depends on domain/
- ✅ Depends on engine/
- ✅ Imports external libraries (httpx, anthropic, pymupdf, etc.)
- ✅ Implements Protocol interfaces from ports.py
- ❌ No business logic (that belongs in engine/)

**Example:**
```python
# adapters/storage/local_disk.py
class LocalDiskStore:
    def store(self, artifact: RawArtifact, content: bytes) -> str:
        hash_id = hashlib.sha256(content).hexdigest()
        path = f"data/raw/{artifact.jurisdiction}/{hash_id}"
        with open(path, "wb") as f:
            f.write(content)
        return hash_id
    
    def fetch(self, artifact_id: str) -> Optional[bytes]:
        path = f"data/raw/.../{artifact_id}"
        with open(path, "rb") as f:
            return f.read()
```

### 4. Persistence Layer (`src/municipal_intel/persistence/`)

**Responsibility:** Data access via ORM

**Files:**
- `db.py` — SQLAlchemy engine setup (SQLite ↔ PostgreSQL via env var)
- `tables.py` — ORM models (declarative base)
- `repository.py` — Data access layer (save, fetch, query)

**Rules:**
- ✅ SQLAlchemy 2.0 async/sync
- ✅ Depends on domain/ (models)
- ✅ Swappable via DATABASE_URL env var

**Example:**
```python
# persistence/db.py
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///municipal_intel.db")
engine = create_engine(DATABASE_URL)

# persistence/tables.py
class ProjectTable(Base):
    __tablename__ = "extracted_projects"
    id: int = Column(Integer, primary_key=True)
    case_id: str = Column(String, unique=True)
    # Fields match domain/models.py ExtractedProject
```

---

## Data Flow (How It All Works Together)

```
1. PortalConnector (Adapter)
   ↓ Fetches documents from municipal portal
   
2. ArtifactStore (Adapter)
   ↓ Hashes + stores raw PDF (immutable)
   
3. Pipeline (Engine)
   ↓ Coordinates: triage → extract → score
   
4. DocumentExtractor (Adapter)
   a. PageTriageFilter (Deterministic, $0)
      ↓ PyMuPDF keyword scoring
   b. LLMExtractor (Selective, Claude/Gemini)
      ↓ Structured extraction + Pydantic validation
   
5. ExtractedProject (Domain)
   ↓ Pydantic v2 validated, verbatim grounded
   
6. EntityEnricher (Adapter, Phase 2)
   ↓ CAD + SOS lookup
   
7. Scorer (Engine)
   ↓ Trade-vertical + subscriber-specific scoring
   
8. AlertNotifier (Adapter)
   ↓ 7:00 AM HTML/email digest
   
9. Repository (Persistence)
   ↓ Saves everything to SQLite/PostgreSQL
```

---

## Phase Transitions (How Adapters Swap)

### Phase 1 → Phase 2 (Add Entity Enrichment)

**Phase 1:**
```python
# No enrichment
pipeline = Pipeline(
    store=LocalDiskStore(),
    extractor=LLMExtractor(),
    enricher=NullEnricher(),  # Does nothing
)
```

**Phase 2:**
```python
# Add entity enrichment (1 line change)
pipeline = Pipeline(
    store=LocalDiskStore(),
    extractor=LLMExtractor(),
    enricher=TxCadSosEnricher(cad_api_key=os.getenv("CAD_API_KEY")),
)
```

**Business logic in `engine/pipeline.py` doesn't change.** The enricher protocol is designed to be optional.

---

### Phase 2 → Phase 3 (Upgrade Infrastructure)

**Phase 2:**
```python
# Local storage, SQLite
DATABASE_URL = "sqlite:///municipal_intel.db"
artifact_store = LocalDiskStore()
notifier = HtmlFileNotifier()
```

**Phase 3:**
```python
# Cloud storage, PostgreSQL, production email
DATABASE_URL = "postgresql://prod-db.rds.amazonaws.com/..."
artifact_store = R2ObjectStore(r2_bucket="municipal-intel", r2_key=os.getenv("R2_KEY"))
notifier = ResendEmailNotifier(resend_key=os.getenv("RESEND_API_KEY"))
```

**Zero changes to business logic.** Only 1-line config changes in `__main__`.

---

## Anti-Patterns We Avoid

### ❌ Pattern 1: Framework-Coupled Business Logic
```python
# BAD: Can't test without FastAPI running
from fastapi import FastAPI
app = FastAPI()

@app.post("/extract")
async def extract_endpoint(pdf: UploadFile) -> dict:
    # Business logic mixed with HTTP handling
    return extract_project(pdf.file)  # Can't test this
```

**Solution:** Separate concerns
```python
# GOOD: Business logic testable independently
def extract_project(content: bytes) -> ExtractedProject:
    # Pure logic, no FastAPI
    pass

# CLI adapter
@click.command()
def run_city(city: str):
    content = fetch_from_portal(city)
    project = extract_project(content)
    print(project)
```

### ❌ Pattern 2: Hardcoded Configuration
```python
# BAD: Can't scale to multiple cities
class Extractor:
    COPPELL_PORTAL = "https://coppelltexas.legistar.com"
    CARROLLTON_PORTAL = "https://carrolltontexas.legistar.com"
    
    def fetch(self, city: str):
        if city == "tx_coppell":
            return fetch_from(self.COPPELL_PORTAL)
```

**Solution:** Config-driven
```python
# GOOD: 50 cities with no code change
# configs/cities/tx_coppell.yaml
city: Coppell
portal_type: legistar
portal_config:
  base_url: https://coppelltexas.legistar.com
```

### ❌ Pattern 3: Hallucination-Prone Extraction
```python
# BAD: No grounding, fields can be guessed
class Project:
    acreage: float  # What if document says "approx 5 acres"?
    # We'll guess 5.0, hallucinate 10.0?
```

**Solution:** Verbatim grounding
```python
# GOOD: Every field must cite source
class ExtractedProject(BaseModel):
    acreage: Optional[float] = None  # None if not explicitly stated
    verbatim_quote: str  # Prove it came from text
    source_page_numbers: list[int]
```

---

## Testing Strategy

### Unit Tests (No Infrastructure)
```python
# tests/test_domain_models.py
def test_extracted_project_validation():
    # Pure Pydantic, no database
    project = ExtractedProject(
        case_or_permit_id="PD-123",
        verbatim_quote="...",
        # ...
    )
    assert project.confidence_score >= 0.0
```

### Integration Tests (With Real Claude)
```python
# tests/test_llm_extraction.py
def test_extraction_grounding():
    # Uses real Claude on fixture PDFs
    # Validates that verbatim_quote is actually in source text
    project = extractor.extract_project(fixture_artifact)
    assert fixture_text.find(project.verbatim_quote) >= 0
```

### End-to-End Tests (Full Pipeline)
```python
# tests/test_pipeline.py
async def test_pipeline_full_flow():
    # Fetches sample PDF, runs through entire pipeline
    # Validates: state transitions, database saves, digest generation
    pipeline = Pipeline(LocalDiskStore(), LLMExtractor())
    result = await pipeline.process(sample_coppell_permit)
    assert result.state == "SCORED"
    assert result.confidence_score > 0.7
```

---

## Cost Optimization

### Stage A: Deterministic Triage ($0)
```python
# adapters/extractors/page_triage.py
def triage_pages(artifact: RawArtifact, content: bytes) -> list[int]:
    keywords = ["commercial", "PD-", "SUP", "rezoning", "sq ft"]
    high_signal_pages = []
    
    for page_num, text in extract_pages(content):
        if any(kw in text for kw in keywords):
            high_signal_pages.append(page_num)
    
    return high_signal_pages  # Discard 90% of pages
```

**Cost:** Deterministic, local, $0

### Stage B: Selective LLM Extraction ($0.08–0.12 per project)
```python
# adapters/extractors/llm_extractor.py
def extract_project(artifact: RawArtifact, high_signal_pages: list[int]) -> Optional[ExtractedProject]:
    # Only send high-signal pages to Claude (12 pages instead of 150)
    # Cost: 12 pages × 3K tokens × $3/1M = $0.11
    return await claude.extract_structured(high_signal_pages)
```

**Cost:** Selective LLM, $0.08–0.12 per project

**Monthly (50 PDFs/day):**
- Stage A: $0 × 1,500 = $0
- Stage B: $0.10 × 1,500 = $150
- **Total: $150/month LLM cost**

---

## Configuration Hierarchy

### Project Level
```python
# .env
ANTHROPIC_API_KEY=sk-ant-...
DATABASE_URL=sqlite:///municipal_intel.db
```

### State Level
```yaml
# configs/states/tx.yaml
state: TX
enrichment:
  cad_lookup:
    enabled: true
    api_url: https://...
```

### City Level
```yaml
# configs/cities/tx_coppell.yaml
city: Coppell
state: TX
county: Dallas
portal_type: legistar
portal_config:
  base_url: https://coppelltexas.legistar.com
  client_id: "..."
```

---

## Determinism (Same Input = Same Output)

**Why it matters:** You need to validate that extraction quality doesn't degrade over time.

```python
# Given same PDF + same triage rules + same LLM model
# You should get identical output every time

def test_deterministic_extraction():
    artifact = sample_permit_pdf
    
    result1 = extractor.triage_pages(artifact)
    result2 = extractor.triage_pages(artifact)
    
    assert result1 == result2  # Same pages selected
    
    project1 = extractor.extract_project(artifact, result1)
    project2 = extractor.extract_project(artifact, result2)
    
    # Same seed to Claude = same output
    assert project1.case_or_permit_id == project2.case_or_permit_id
```

**Implementation:** Use `temperature=0` for Claude (deterministic), log random seeds for reproducibility.

---

## Next: Implementation

1. **Week 1:** Implement `engine/pipeline.py` (state machine)
2. **Week 2:** Implement `adapters/storage/local_disk.py` (artifact storage)
3. **Week 3:** Implement `adapters/extractors/page_triage.py` (Stage A)
4. **Week 4:** Implement `adapters/extractors/llm_extractor.py` (Stage B)
5. **Week 5–8:** CLI, configuration, testing, validation

---

## Key Takeaway

**Hexagonal architecture lets you:**
- ✅ Test business logic without infrastructure (fast, cheap, reliable)
- ✅ Swap implementations (SQLite ↔ Postgres, LocalDisk ↔ R2, Claude ↔ Gemini)
- ✅ Scale to 50+ cities with zero code changes (config-driven)
- ✅ Prove extraction quality via deterministic tests
- ✅ Optimize costs by swapping expensive components

**Result:** When Phase 1 MVP proves viable, Phase 2 / Phase 3 upgrades take days, not weeks.
