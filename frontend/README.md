# MinLane frontend

Next.js 15 (App Router) + React 19 + TypeScript + Tailwind 3 + TanStack Query + Zod + Clerk.
The customer app **and its API** live here; the Python backend (`../backend`) is the daily
ingestion worker. See [../backend/docs/ARCHITECTURE.md](../backend/docs/ARCHITECTURE.md),
"Customer-Facing App".

## Run

```bash
npm install
cp .env.example .env.local   # then fill in Clerk keys and DATABASE_URL
npm run dev                  # http://localhost:3000
```

`NEXT_PUBLIC_DATA_SOURCE=sample` runs on fictional leads with no sign-in or database.
`NEXT_PUBLIC_DATA_SOURCE=api` serves real Dallas leads from Neon and requires sign-in.

## Checks

```bash
npm run type-check   # tsc --noEmit
npm run lint         # next lint
npm test             # node:test, bundled with esbuild
npm run build        # production build
```

Unit tests use `node:test` + esbuild rather than Vitest because Vite's Rollup native module is
blocked by Application Control on some Windows machines.

## Screens

| Route | Purpose |
|---|---|
| `/` | Home page built to convert: "Start free 30-day trial" (no card) in header, hero, pricing and closing sections plus a fixed mobile bar; live aggregate numbers (open jobs, new this week, stated value); sample lead; how it works; $184/month plan; FAQ. Signed-in visitors see "Go to my leads" |
| `/feed` | **My Leads**: one workspace. Company trades; Inbox / Saved / In progress / Closed / Not a fit tabs with counts; search, stage and trade filters; List or Map |
| `/permits` | Redirects to `/feed` (Browse was merged into My Leads) |
| `/digest` | Preview of the 7:00 AM email (top 10 Inbox jobs, 80+). Email sending is not built yet |
| `/onboarding` | Company setup after sign-up (starts the 30-day trial); later, verify a TDLR license |
| `/terms`, `/privacy` | Terms of Service and Privacy Policy (drafts pending attorney review) |
| `/sign-in`, `/sign-up` | Clerk (sign-up redirects to `/onboarding`) |

**Today (`/feed`, where sign-in lands):** the daily work queue, modeled on sales task queues
(Salesloft/Outreach "today" lists, Superhuman-style inbox zero) as three tabs, one open at a time
(the first with work opens, and a finished tab offers the next): ① **Call today** — Call first
leads until the company has worked 5 jobs today (a finishable daily goal, then a caught-up state);
② **Follow up** — Saved jobs with a matching trade permit filed after saving, Contacted jobs with no
update for 3 days, Bidding jobs with none for 7; ③ **New early projects** — up to 3 Research first
leads. Each item is three lines (what, why now, who) with one-click Called / Save / Not a fit /
Won / Lost, Copy opener, **Later** (hides it until the next DFW day for the whole company:
`tenant_project_snooze`, `municipal_snooze_project()`), Undo, and Details (the full card). Rules
live in `src/lib/today.ts`.

**All leads (`/leads`):** the full inbox, tabs, filters and map. **Settings (`/settings`):** trades,
cities and the company introduction.

**Lead card** (one per address): priority badge, "New" / status badges, headline (TDLR project
name for registration leads, else the lead's own building permit), address, value (or building
size when the city leaves value blank), and a **lead signal** with record age, the source's status
for that record, feed-added date, and source when available. Cards
show relevant trades and an outreach recommendation, not confirmed bid openings. Historical
permit timing informs that recommendation where measured. Cards also show scope, inbox actions with Undo,
and the full list of supporting public records on demand. Missing dates render "Not stated".

**My Next 5 (pilot):** Toggle in the Inbox to get up to five unworked Dallas/Fort Worth
leads with a score of 80+ and a public-record date in the last seven local calendar dates
(including today). It respects the company assignment and feed filters. Set a minimum building
size to omit smaller or unstated sizes.

**Lead score and job size:** The backend score favors $100K–$3M jobs (size from the stated value,
else $100/sq ft of listed area) and recent records; $25M+ projects score lower and carry a note
that trades on them are often chosen early. The Job size filter (Under $100K, $100K–$3M,
$3M–$25M, $25M and up) uses the same bands; jobs with neither value nor size appear only under
Any size.

**Call opener:** Every card has an editable opener built only from the record (type, date,
name, size, address) and the company's own introduction, which any team member sets under Edit
(`tenants.outreach_profile`, max 300 characters). It never names a person or adds claims.

**Suggested next step:** Filter the full Inbox or My Next 5 by Call first, Research first, Verify
first or Deprioritize. The filter applies the same rules as the card (record status checks, stage,
record age and local permit timing), so every job falls in exactly one of the four. Applications
the city lists as Incomplete Submittal, and Dallas permits whose description says not to issue or
process them, are always "Verify first" and never appear in Call first or My Next 5. When the
source has no building permit status (City of Dallas, appraisal district), the card says so and
keeps the lead out of Call today. Dallas cards are
titled by the applicant's description with city staff routing notes removed. Unrecognized statuses,
records the source no longer returns, and Fort Worth trade permits filed on the same parcel under
another address also make a lead "Verify first". Cards note when other active building permits share
the address. `/data-limitations` lists every known limitation in one place and is linked from every
page footer and each card's evidence.

**Who to contact:** Always shown. Lists the organizations named on the lead's own TDLR registration or the
contractor named on the lead's building permit, with links to the records. When the record names
no company (most Dallas permits), the card says so and offers a Google search for the address.
Dallas and Fort Worth leads tied to a specific city building permit also show its number and a link
to the official permit search. Customers can check for a contractor or applicant there; MinLane does
not fetch data from the portal, and an applicant is not necessarily the general contractor.
These are starting points, not verified bid contacts. Personal contact details
and unverified phone numbers are not imported by this feature. Each company has
"Find contact info" links (Google and LinkedIn searches for the name); nothing is
looked up or stored by MinLane.

**Planned construction:** When a registration lead's Texas registration lists a start or
completion date, the card shows it separately from filing and feed dates.
These are reported estimates, not bid deadlines or confirmed milestones.

**Texas registration at this address:** On a city-permit lead, a registration that only shares
the street address is shown in its own box (name, scope, status, companies, planned dates,
source) with a note that nothing links the two records. Its details never fill the permit's
title, scope, contacts or schedule.

**Saved leads:** An in-app notice highlights the latest matching trade permit dated after the
day the lead was saved, with a source link when available. Same-day records have no reliable
ordering relative to the save and don't trigger the notice. No email is sent.

**Map**: MapLibre GL + OpenFreeMap tiles (free, no key, no cookies). `npm run dev`/`build`
first copy MapLibre's worker into `public/maplibre/` (`scripts/copy-maplibre-worker.mjs`,
git-ignored output).

## API (`src/app/api`, server-only code in `src/server`)

| Endpoint | Returns |
|---|---|
| `GET /api/me` | `{ tenant_id, tenant_name, trades, min_priority }` |
| `GET /api/leads?view=&q=&stage=&trade=&minPriority=&limit=&offset=` | `{ projects: LeadProject[], total }`, highest priority first. `view`: inbox, saved, active, closed, dismissed |
| `GET /api/leads/counts` | `{ inbox, saved, active, closed, dismissed }` |
| `PUT /api/leads/status` `{ project_id, status }` | Sets a job's status for your company (`NEW` returns it to the inbox) |
| `PUT /api/subscription` `{ trades }` | Updated account; leads are re-linked immediately |
| `POST /api/onboarding` `{ company_name, trades, accept_terms, … }` | Creates your company, starts the 30-day trial, optionally verifies a license (201) |
| `POST /api/license` `{ license_number }` | Verifies a TDLR A/C or Electrical Contractor license and adds the badge |

Lead endpoints return 402 `TRIAL_ENDED` once a trial has ended (the database enforces the same rule).

Schemas: `src/lib/validators.ts` (validated on both sides). Errors are `{ code, message }`:
`UNAUTHENTICATED` 401, `NO_TENANT` / `EMAIL_NOT_VERIFIED` 403, `INVALID_INPUT` 400,
`AUTH_NOT_CONFIGURED` 503.

## Security model

- Every request: Clerk session → **verified** primary email → Postgres transaction on the
  read-only `municipal_app` role with `app.current_user_id` set. Row-level security returns only
  that user's company's leads; non-members see nothing.
- The only write (trades) goes through `municipal_update_my_subscription()`, which re-checks
  membership in the database.
- `DATABASE_URL` is server-only and must be the `municipal_app` role with `sslmode=require`;
  the server refuses to start a pool otherwise.
- Customers are linked by email with
  `municipal-intel upsert-tenant --name "<Company>" --user-id <email>` (backend CLI).

**Our pricing approach (decided 2026-12-05):** one plan, $184/month flat after a 30-day free trial (no card for the trial); `PRICE_MONTHLY_USD` in `src/lib/legal.ts`. Billing (Stripe) is not built yet.

## Known gaps

- Email digest delivery, map view, saved searches.
- Multiple companies per user: the first company (by name) is used.
- `next lint` is deprecated in Next 16; migrate to the ESLint CLI before upgrading.
- No browser end-to-end tests yet.
