# MinLane — Live Production Status & Ops Sheet

**Domain:** `https://minlane.com`
**Repo:** `aknath1996/municipal-intelligence`
**Database:** Neon PostgreSQL (`municipal_app` RLS read-only + `SECURITY DEFINER` write RPCs; `municipal_ingest` for backend pipeline)
**Automation:** GitHub Actions `.github/workflows/daily-dfw-pipeline.yml` (Daily 6:00 AM CST + strict `audit-metro` gate)

---

## 1. Neon Migrations (`backend/migrations/`)

| Migration | Purpose | Status |
|---|---|---|
| `0001` – `0026` | Core RLS schema, 8 DFW cities, TDLR parties/schedule, Fort Worth/Accela hydration, Google Places + Bid Desk enrichment, Call Notes, Free Monday Radar, `$19` unlocks, Public Preview | Applied in Neon |
| `0027_stripe_billing_and_bid_value.sql` | `tenants.stripe_customer_id` / `stripe_subscription_id`, `municipal_sync_tenant_billing*` RPCs, and `tenant_project_status.bid_value_usd` ROI column/RPC | Applied in Neon (verified Dec 19, 2026) |
| `0028_austin_coverage_area.sql` | Add Austin, TX to `coverage_areas` with `verifies_trade_permits=TRUE` | Applied in Neon (verified Dec 20, 2026) |
| `0029_houston_sa_coverage_areas.sql` | Add Houston + San Antonio to `coverage_areas` (TDLR-only, `verifies_trade_permits=FALSE`) | Applied in Neon (verified Dec 20, 2026) |
| `0030_el_paso_irving_coverage_areas.sql` | Add El Paso + Irving to `coverage_areas` (TDLR-only, `verifies_trade_permits=FALSE`) | Applied in Neon (verified Dec 20, 2026) |
| `0031_san_antonio_full_trade_verification.sql` | Flip San Antonio `verifies_trade_permits` FALSE→TRUE (new `ckan_permits` connector gives separate MEP permits) | Applied in Neon (verified Dec 20, 2026) |
| `0032_seven_day_trial.sql` | Shorten self-serve trial in `municipal_create_my_company` from 14 days → 7 days | Applied in Neon (verified Dec 20, 2026) |
| `0033_gc_quote_desk_rfqs.sql` | Add `minlane_rfqs` table for `/rfq` GC Quote Desk (inbound commercial MEP bid requests routed to active paid subscribers) | Applied in Neon (verified Dec 21, 2026) |

---

## 2. Vercel Production Environment Variables (`frontend/`)

| Variable | Kind | Status |
|---|---|---|
| `DATABASE_URL` | Secret (`municipal_app`) | Configured |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Config | Configured |
| `CLERK_SECRET_KEY` | Secret | Configured |
| `NEXT_PUBLIC_APP_URL` | Config (`https://minlane.com`) | Configured |
| `STRIPE_SECRET_KEY` | Secret | Pending Stripe entity setup (Checkout safely falls back to `mailto:admin@minlane.com`) |
| `STRIPE_PRICE_ID_MONTHLY` | Config (`$79/mo` recurring Stripe Price ID, `interval=month`) | Pending Stripe entity setup |
| `STRIPE_PRICE_ID_6MO` | Config (`$395 / 6-month prepay` Stripe Price ID, `interval=month interval_count=6`) | Pending Stripe entity setup |
| `STRIPE_WEBHOOK_SECRET` | Secret (`/api/webhooks/stripe`) | Pending Stripe entity setup |
| `ANTHROPIC_API_KEY` | Secret (for `/api/leads/analyze` AI insight) | **Needs to be added to Vercel** |

---

## 3. GitHub Actions Secrets (`aknath1996/municipal-intelligence`)

* `INGEST_DATABASE_URL` — Synced
* `GOOGLE_PLACES_API_KEY` — Synced
* `HUNTER_API_KEY` — Synced
* `RESEND_API_KEY` — Synced (verified live Dec 20, 2026)
* `DIGEST_FROM_EMAIL` — Synced (`MinLane <hello@minlane.com>`)

---

## 4. UI Polish (2026-12-19)

**Files changed:** `frontend/src/components/business/lead-card.tsx`, `today.tsx`, `app/page.tsx`

| Area | Before | After |
|---|---|---|
| Lead card header | Title crammed inline with 4 badges (Early Bid Window, Score, New, Status) | Title on its own line; Early Bid Window + status chip appear below as a subdued row |
| Status chip | Dark `bg-slate-800 text-white` | Quiet `bg-slate-200 text-slate-700` |
| "New" badge | Separate `bg-primary-600` badge | Removed (redundant in feed context) |
| Score | Floating badge inline with title | Small `text-slate-400` label below value on the right |
| Contact party items | Single run-on `flex flex-wrap` horizontal line (name, phone, email, links all in one) | 2-line structure: name/role on top, contact links indented below |
| Today card — badge order | "Early Bid Window" badge before title | Title first; badge drops below |
| Today card — Copy opener / Later | Full-height border buttons same weight as primary actions | Compact ghost text buttons (`text-xs`, no border) |
| Homepage "Why Switch" cards | Tinted `bg-primary-50/40 border-primary-200` | Plain `bg-white border-slate-200` |
| LiveStats callout box | `bg-sky-50/70 border-sky-200` | `bg-slate-50 border-slate-200` |

---

## 5. Product Capabilities (Parity with SpecRoute)

* **13 Texas Cities + Early TDLR Filings:** Dallas, Fort Worth (via unblocked Accela PDF reports `reportID=761` & `821`), Plano, Frisco, McKinney, Allen, Arlington, Richardson, Irving (DFW); Austin (Socrata + TDLR, full trade verification); El Paso, Houston + San Antonio (TDLR early-registration signals).
* **Daily 5-Call `Today` Queue & Follow-Ups:** Auto-surfaces overdue contacted/bidding jobs and post-save trade permit filings; DFW-timezone-accurate snooze.
* **Smart Multi-Token Search:** Instant parsing of queries like `dallas hvac >1m` or `tdlr frisco` on `/leads`.
* **Self-Serve Billing (`$79/mo` flat team plan):** `/api/billing/checkout`, `/api/billing/portal`, and `/api/webhooks/stripe` (supports both `$79/mo` subscriptions and `$19` single-lead unlocks, with graceful downgrade to Free Monday Radar on cancellation).
* **Anti-Dump Worked-Pipeline CSV Export:** Available to `ACTIVE` subscribers on worked tabs (`Saved`, `Active`, `Closed`) only—raw Inbox bulk exports are disabled.

---

## 6. Gap Closures vs SpecRoute (shipped 2026-12-20)

### P0 — Stripe 6-Month Prepay Tier

**Stripe Price to create:** `interval=month`, `interval_count=6`, `unit_amount=39500` ($395.00 USD). Set resulting Price ID as `STRIPE_PRICE_ID_6MO` in Vercel. The existing `/api/webhooks/stripe` subscription handler works unchanged.

**What shipped:**
- `lib/legal.ts`: `PRICE_6MO_USD=395`, `PRICE_6MO_MONTHS=6`, `PRICE_6MO_SAVINGS_USD=79`
- `api/billing/checkout/route.ts`: accepts `{"plan": "monthly" | "6mo"}` body; routes to correct Stripe Price ID
- `components/business/subscription-bar.tsx`: two side-by-side buttons — `$79/mo` (primary) + `$395/6mo (save $79)` (secondary)
- `app/page.tsx`: prepay callout badge in the pricing card

**Still needed:** Stripe entity setup + both Price IDs set in Vercel. Checkout falls back to `mailto:admin@minlane.com` until keys are live.

---

### P1 — Persistent Top-5-Free Lead Gating (replaces 14-day hard cutoff)

Expired-trial / free-radar users now see 5 leads (addresses, project info, priority scores) instead of a 402 error page. GC contact paths are stripped. A "5 of N leads shown" upgrade wall renders after the last visible card.

**What shipped:**
- `api/leads/route.ts`: uses `getAccount` (not `getAccountWithAccess`); when `!has_access`, enforces `limit=5, offset=0` and strips `project_parties`; returns `{gated: true, gated_total: N}`
- `api/leads/counts/route.ts`: uses `getAccount` — expired users see real tab counts (conversion pressure)
- `lib/validators.ts`: `LeadPageSchema` gains optional `gated` and `gated_total` fields (fully backwards compatible)
- `components/business/leads-workspace.tsx`: upgrade wall after the 5 cards; links to `/#pricing`
- `lib/legal.ts`: `FREE_LEAD_PREVIEW_COUNT = 5`

---

### P1 — AI Bid-Opportunity Insight (Claude Haiku)

Active subscribers see an "AI insight" button on each lead card. On click, calls Claude Haiku with the project's stage, trades, stated value, and scope to generate a 2-3 sentence practical bid-approach summary.

**What shipped:**
- `api/leads/analyze/route.ts`: POST `{project_id}` → queries project from DB → calls `claude-haiku-4-5-20251001` → returns `{analysis: string}`
- `components/business/lead-card.tsx`: `showAiInsight` prop; self-contained local state; inline analysis panel with dismiss

**Still needed:** Add `ANTHROPIC_API_KEY` to Vercel. Route returns `503 NOT_CONFIGURED` gracefully until set.

---

### P2 — Kanban Pipeline View (`/pipeline`)

New page showing Saved → In Progress → Won/Lost columns with job counts and total stated value. Active subscribers only; gated users see upgrade CTA.

**What shipped:**
- `app/pipeline/page.tsx`: 3-column Kanban using existing `useLeads` per view; full `LeadCard` per row with status actions
- `components/layout/site-header.tsx`: "Pipeline" nav link added between "All leads" and "Daily digest"

---

### P2 — Live Data Inventory Counts (homepage)

**Already live** via `LiveStats` component (`getPublicStats()` + `getPublicCoverage()`). Shows open jobs, weekly filings, stated value, and per-trade breakdown. No code change needed.

---

### P3 — Texas Statewide Expansion (Austin live; Houston + SA deferred)

**Austin shipped (2026-12-20):**
- `backend/configs/cities/tx_dallas_metro.yaml`: `tx_austin_opendata` Socrata entry — dataset `3syk-w9eu` on `data.austintexas.gov`. Fields verified live: `permittype` (BP/MP/EP/PP), `permit_class_mapped='Commercial'` extra-where filter, `original_city='AUSTIN'`, `issue_date`, `original_address1`, `original_zip`, `total_job_valuation`, `total_new_add_sqft`.
- `backend/migrations/0028_austin_coverage_area.sql`: Adds Austin, TX to `coverage_areas` with `verifies_trade_permits=TRUE` (same-feed M/E/P means MISSING_TRADE_PERMIT detection is fully live for Austin).
- **Existing `daily-dfw-pipeline.yml` picks Austin up automatically** — no workflow changes needed.

**TDLR early-signal added:** `tx_austin_tdlr_tabs` entry in `tx_dallas_metro.yaml` with `location_city_id: 77` (verified 2026-12-20 via browser network inspection). Austin now has both Socrata permit data AND TDLR pre-permit registrations — full signal stack identical to Dallas and Fort Worth.

**Houston shipped (2026-12-20):** `tx_houston_tdlr_tabs` entry in `tx_dallas_metro.yaml`, `location_city_id=785` (verified). Generates `EARLY_TDLR_REGISTRATION` leads. No city permit feed available — `verifies_trade_permits=FALSE`.

**San Antonio shipped (2026-12-20):** Now a **full trade-verification city.** Two sources: `tx_san_antonio_ckan` (new `ckan_permits` connector → City of SA "Permits Issued" CSV with separate MEP permits) + `tx_san_antonio_tdlr_tabs` (early signal, id=1537). Smoke-tested live: 289 commercial building permits + 831 matched trade permits over 180 days. `verifies_trade_permits=TRUE` via migration `0031`.

**El Paso + Irving shipped (2026-12-20):** `tx_el_paso_tdlr_tabs` (id=522) and `tx_irving_tdlr_tabs` (id=821), reusing SpecRoute's verified TABS IDs. Both TDLR-only, `verifies_trade_permits=FALSE`. Migration `0030`.

### P3 follow-up — city permit feed audit (2026-12-20)

Investigated record-level permit open data for the 4 TDLR-only cities:

| City | Feed type | Trade (MEP) permits? | Verdict |
|---|---|---|---|
| **San Antonio** | CKAN CSV (`data.sanantonio.gov`, dataset `05012dcb-…`) | **YES** | ✅ **DONE — `ckan_permits` connector built & live-tested. SA is now a full MISSING_TRADE_PERMIT city.** |
| Houston | CKAN (aggregate only) | No | Not usable — only monthly residential summaries, no record-level commercial. Stay TDLR-only. |
| El Paso | ArcGIS Hub | Unclear | Needs manual portal check at `city-of-el-paso-open-data-coepgis.hub.arcgis.com`. Stay TDLR-only until verified. |
| Irving | None accessible | — | No public machine-readable permit feed. Stay TDLR-only. |

**`ckan_permits` connector (shipped 2026-12-20):** `backend/src/municipal_intel/adapters/connectors/ckan_permits.py`. Config-driven like Socrata/ArcGIS — downloads one CKAN CSV, filters by permit type + issue date in memory, parses SA's embedded "STREET, City of …, ST ZIP" address, and includes the permit type in `filing_id` so trade sub-permits (which reuse the parent building permit number) stay distinct. Registered in `cli.py` `_CONNECTORS` + `_SOURCE_SYSTEMS`. Reusable for any other city that publishes a single CKAN permit CSV.
