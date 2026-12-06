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
| `/` | Landing page with one fictional sample lead |
| `/feed` | **My Leads**: edit your company's trades; top open jobs (priority 80+ of 100) |
| `/permits` | Browse: search address / project name / permit #, filter by stage and trade, load more |
| `/digest` | Preview of the 7:00 AM email (top 10, 80+). Email sending is not built yet |
| `/sign-in`, `/sign-up` | Clerk |

**Lead card** (one per address): priority badge, headline (TDLR project name, else building
permit type), address, stage, value, why it matters, trades still open, scope, and on demand the
public records behind the lead with source links. Missing facts render "Not stated".

## API (`src/app/api`, server-only code in `src/server`)

| Endpoint | Returns |
|---|---|
| `GET /api/me` | `{ tenant_id, tenant_name, trades, min_priority }` |
| `GET /api/leads?q=&stage=&trade=&minPriority=&limit=&offset=` | `{ projects: LeadProject[], total }`, highest priority first |
| `PUT /api/subscription` `{ trades }` | Updated account; leads are re-linked immediately |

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

## Known gaps

- Email digest delivery, map view, saved searches.
- Multiple companies per user: the first company (by name) is used.
- `next lint` is deprecated in Next 16; migrate to the ESLint CLI before upgrading.
- No browser end-to-end tests yet.
