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

---

## 2. Vercel Production Environment Variables (`frontend/`)

| Variable | Kind | Status |
|---|---|---|
| `DATABASE_URL` | Secret (`municipal_app`) | Configured |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Config | Configured |
| `CLERK_SECRET_KEY` | Secret | Configured |
| `NEXT_PUBLIC_APP_URL` | Config (`https://minlane.com`) | Configured |
| `STRIPE_SECRET_KEY` | Secret | Pending Stripe entity setup (Checkout safely falls back to `mailto:admin@minlane.com`) |
| `STRIPE_PRICE_ID_MONTHLY` | Config (`$79/mo` recurring Price ID) | Pending Stripe entity setup |
| `STRIPE_WEBHOOK_SECRET` | Secret (`/api/webhooks/stripe`) | Pending Stripe entity setup |

---

## 3. GitHub Actions Secrets (`aknath1996/municipal-intelligence`)

* `INGEST_DATABASE_URL` — Synced
* `GOOGLE_PLACES_API_KEY` — Synced
* `HUNTER_API_KEY` — Synced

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

* **8 DFW Cities + Early TDLR Filings:** Dallas, Fort Worth (via unblocked Accela PDF reports `reportID=761` & `821`), Plano, Frisco, McKinney, Allen, Arlington, Richardson.
* **Daily 5-Call `Today` Queue & Follow-Ups:** Auto-surfaces overdue contacted/bidding jobs and post-save trade permit filings; DFW-timezone-accurate snooze.
* **Smart Multi-Token Search:** Instant parsing of queries like `dallas hvac >1m` or `tdlr frisco` on `/leads`.
* **Self-Serve Billing (`$79/mo` flat team plan):** `/api/billing/checkout`, `/api/billing/portal`, and `/api/webhooks/stripe` (supports both `$79/mo` subscriptions and `$19` single-lead unlocks, with graceful downgrade to Free Monday Radar on cancellation).
* **Anti-Dump Worked-Pipeline CSV Export:** Available to `ACTIVE` subscribers on worked tabs (`Saved`, `Active`, `Closed`) only—raw Inbox bulk exports are disabled.
