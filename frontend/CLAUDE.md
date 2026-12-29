# CLAUDE.md — MinLane Frontend

Next.js 15 App Router · Tailwind · Clerk · direct Postgres via `pg` · Vercel

---

## Stack & conventions

- **Framework:** Next.js 15 App Router (`src/app/`). Static/ISR pages preferred; `dynamicParams = false` on SEO routes.
- **Auth:** Clerk (`@clerk/nextjs`). Protected routes declared in `src/middleware.ts`. API routes verify sessions themselves (no redirect, return JSON 401).
- **DB:** Direct Postgres via `pg` pool (`src/server/db.ts`). No ORM. All public-facing queries go through `SECURITY DEFINER` functions in the DB — never raw table access from public server functions.
- **Styling:** Tailwind. Design system in `src/components/ui/`. Reuse existing components before creating new ones.
- **Pricing:** Always use constants from `src/lib/legal.ts` (`PRICE_MONTHLY_USD`, `TRIAL_DAYS`, etc.). Never hardcode a price or trial length anywhere else.
- **Error handling:** API routes return structured JSON errors. No `res.status(500).json({ error: "string" })` — use a consistent shape.
- **Env vars:** `NEXT_PUBLIC_APP_URL` is the canonical site origin (fallback `LEGAL.website`). Used by sitemap, robots, canonical tags, and billing redirects.

---

## Public vs protected routes

Protected (Clerk guards in middleware): `/feed`, `/leads`, `/pipeline`, `/permits`, `/settings`, `/digest`, `/onboarding`, `/admin`, `/sign-in`, `/sso-callback`, `/api/*` (self-verified).

Public (no auth): `/`, `/terms`, `/privacy`, `/data-limitations`, `/rfq`, `/robots.txt`, `/sitemap.xml`, `/tdlr-project-search`, `/texas/**`.

**Keep robots.ts and sitemap.ts in sync whenever a route changes status.**

---

## SEO pages (`/texas/[city]/[trade]` + `/tdlr-project-search`)

Built 2026-12-29. Config-driven — all 13 cities × 3 trades are generated from one template.

### Adding a new city

1. Append a `CityConfig` to `CITIES` in `src/lib/seo-locations.ts`. Fields required:
   - `slug` — URL segment (e.g. `"garland"`)
   - `jurisdiction` — must match `coverage_areas.jurisdiction` exactly (e.g. `"Garland, TX"`)
   - `verifiesTradePermits` — true only if the city publishes separate trade permits
   - `intro(trade)` — unique paragraph; must reflect the city's *actual* data source (see `data-limitations` page for per-city facts). No invented differences.
   - `dataSource(trade)` — one-line answer for the FAQ; must be accurate.
2. That's it. `generateStaticParams`, sitemap, and internal links all update automatically.

### Template component

`src/components/marketing/city-trade-page.tsx` — async server component. Fetches its own data via `getCityTradeStats` / `getCityTradePreview` (migration 0035 functions). Degrades gracefully (honest fallback copy) if DB is unavailable or migration not yet applied — **never shows invented numbers**.

### Data layer

`src/server/public-stats.ts` — all public-facing DB queries. Functions:
- `getPublicStats()` — statewide aggregates for homepage
- `getPublicCoverage()` — per-city totals for homepage pills
- `getPublicPreview()` — masked statewide project previews
- `getCityTradeStats(jurisdiction, trade)` — per-city/trade counts (migration 0035)
- `getCityTradePreview(jurisdiction, trade, limit)` — masked per-city/trade previews (migration 0035)

All use `SECURITY DEFINER` DB functions. PII masking and address scrubbing happen in both the SQL and the TypeScript layer.

### Pricing on SEO pages

Reuse `PRICE_MONTHLY_USD` and `TRIAL_DAYS` from `src/lib/legal.ts`. Never hardcode.

### ISR revalidation

City/trade pages and sitemap: `revalidate = 86400` (1 day). Homepage: `revalidate = 3600` (1 hour). After applying a new migration, trigger a redeploy to bust the static cache immediately — otherwise the new DB data won't appear for up to 24h.

### Homepage city pills (Task 5)

`src/app/page.tsx` — the coverage city pills in the `LiveStats` component now link to their primary SEO page (HVAC) where one exists, via `cityLandingPath(jurisdiction)` from `src/lib/seo-locations.ts`. Cities not in the SEO config render as plain spans. The block is gated on `stats.openJobs > 0`, so it only renders in production where real data exists.

### Helpers in `src/lib/seo-locations.ts`

| Helper | Purpose |
|--------|---------|
| `getCity(slug)` | Look up `CityConfig` by URL slug |
| `getTrade(routeSlug)` | Look up `TradeConfig` by URL slug |
| `getCityByJurisdiction(jurisdiction)` | Look up `CityConfig` by DB jurisdiction key |
| `cityLandingPath(jurisdiction)` | Primary SEO path for a city (HVAC), or null if not configured |
| `allCityTradeParams()` | All city × trade combos — used by `generateStaticParams` and sitemap |
| `cityTradePath/Url/Title/Description/H1` | Canonical URL/metadata builders |
| `cityTradeFaq(city, trade)` | FAQ array shared by visible section and FAQPage JSON-LD |

### Currently configured cities (13)

| City | Slug | `verifies_trade_permits` | Data source |
|------|------|--------------------------|-------------|
| Dallas | `dallas` | ✓ | City open-data + TDLR |
| Fort Worth | `fort-worth` | ✓ | City open-data with status + TDLR |
| Houston | `houston` | ✗ | TDLR only (no city permit feed) |
| Austin | `austin` | ✓ | City open-data + TDLR |
| San Antonio | `san-antonio` | ✓ | City open-data + TDLR |
| El Paso | `el-paso` | ✗ | TDLR only |
| Irving | `irving` | ✗ | TDLR only |
| Arlington | `arlington` | ✗ | Building permits (status) only — no trade permits |
| Plano | `plano` | ✗ | Collin CAD (no status, no trade permits) |
| Frisco | `frisco` | ✗ | Collin CAD |
| McKinney | `mckinney` | ✗ | Collin CAD |
| Allen | `allen` | ✗ | Collin CAD |
| Richardson | `richardson` | ✗ | Collin CAD |

---

## Analytics

Vercel Analytics added 2026-12-29 (`@vercel/analytics`). `<Analytics />` in `src/app/layout.tsx`. Enabled in Vercel dashboard. Combined with Google Search Console (sitemap submitted same date) for full traffic picture.

---

## Migrations (frontend-relevant)

| Migration | What it adds |
|-----------|-------------|
| `0006_public_stats` | `municipal_public_stats()` — statewide aggregates |
| `0008_unverified_trade_cities` | `municipal_public_coverage()` — per-city totals + `verifies_trade_permits` flag |
| `0026_public_preview_fn` | `municipal_public_preview()` — masked statewide project previews |
| `0035_public_city_trade_seo` | `municipal_public_city_trade_stats()` + `municipal_public_city_trade_preview()` — per-city/trade data for SEO pages |

New migrations that add or change public-facing DB functions must be applied before the SEO pages show real numbers (they degrade to fallback copy until applied, so deploys are safe in either order).

---

## Key files

| File | Purpose |
|------|---------|
| `src/lib/legal.ts` | Pricing, trial days, brand constants — single source of truth |
| `src/lib/seo-locations.ts` | City/trade config for SEO pages — add cities here |
| `src/app/robots.ts` | Crawl rules — update when routes change |
| `src/app/sitemap.ts` | Sitemap — auto-includes all SEO pages via config |
| `src/middleware.ts` | Protected route list — keep in sync with robots.ts |
| `src/server/public-stats.ts` | All public DB queries |
| `src/components/marketing/city-trade-page.tsx` | SEO page template |
| `src/app/texas/[city]/[trade]/page.tsx` | Dynamic city/trade route |
| `src/app/tdlr-project-search/page.tsx` | TDLR explainer hub |
| `src/app/layout.tsx` | Root layout — includes `<Analytics />` (Vercel Analytics) |

---

## Do not

- Hardcode prices or trial lengths — always use `src/lib/legal.ts`.
- Add a city/trade page without an honest, accurate `intro` and `dataSource` — no invented differences.
- Expose raw table access through public server functions — go through DB-level `SECURITY DEFINER` functions.
- Link the "Free Monday digest" CTA to `/digest` — that route is auth-protected. Use `/api/radar-signup`.
- Include `/digest`, `/feed`, `/leads`, `/admin`, `/api/*` in the sitemap.
