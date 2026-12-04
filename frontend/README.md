# MinLane frontend

Next.js 15 (App Router) + React 19 + TypeScript + Tailwind 3 + TanStack Query + Zod. Clerk for auth (optional until keys are added).

> **Status: demo scaffold.** All data is fictional sample data, clearly labeled in the UI. Nothing here is connected to real municipal records yet.

## Run

```bash
npm install
npm run dev          # http://localhost:3000
```

## Checks

```bash
npm run type-check   # tsc --noEmit
npm run lint         # next lint
npm test             # node:test, bundled with esbuild
npm run build        # production build
```

Unit tests use `node:test` + esbuild rather than Vitest because Vite's Rollup native module is blocked by Application Control on some Windows machines.

## Screens

| Route | Purpose |
|---|---|
| `/` | Landing: value proposition, one sample result, how it works |
| `/feed` | **My Feed**: projects ranked 1-10 for the user's trades; 7+ shown first |
| `/permits` | Browse: search + city/stage filters |
| `/digest` | Preview of the 7:00 AM email (7+ only) |
| `/sign-in`, `/sign-up` | Clerk when configured, otherwise an explanatory notice |

### Design decisions
- **Three-level card:** (1) score, title, value, address; (2) why it matters, trade chips, fine print; (3) verbatim quote, page numbers, facts, confidence, source link, behind a disclosure.
- **Never guess:** missing fields render "Not stated". Sample records have no source URL, and the UI says so.
- **Score is text + number**, never color alone. Landmarks, skip link, labelled controls, `aria-expanded`, reduced-motion respected.

## Data sources (the switch for going live)

`NEXT_PUBLIC_DATA_SOURCE` in `.env.local`:

- `sample` (default): built-in fictional records in `src/lib/mock-data.ts`.
- `api`: `HttpGateway` in `src/lib/api-client.ts` calls `NEXT_PUBLIC_API_URL`:
  - `GET /projects?q=&jurisdiction=&stage=&limit=&offset=` → `{ permits: ExtractedProject[], total }`
  - `GET /projects/{id}` → `ExtractedProject`

  Responses are validated with Zod (`src/lib/validators.ts`, mirrors the backend Pydantic `ExtractedProject`). A mismatch surfaces as `SCHEMA_MISMATCH` instead of rendering bad data.

## Auth

Clerk activates only when `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` is a real key (`src/lib/auth.ts`). Until then the app runs in demo mode. Routes are public; protect them in `src/middleware.ts` when the real API goes behind auth.

## Roadmap to real data

1. Backend: expose the two endpoints above from the engine's persistence layer.
2. Set `NEXT_PUBLIC_DATA_SOURCE=api`; remove the demo banner path.
3. Server-side relevance: move `scoreProject` weights to the backend scorer; keep `src/lib/relevance.ts` as the display fallback.
4. Persist trade preferences per user (Clerk metadata / API) instead of `localStorage`.
5. Real digest: backend renders the 7:00 AM email from the same rules as `/digest`.
6. Map view: needs geocoded addresses from the extraction/enrichment pipeline.
7. Add component and end-to-end tests once a runnable browser test setup is approved for this environment.

## Known gaps
- No map, saved searches, or pipeline/"watch" states yet.
- No dark mode.
- `next lint` is deprecated in Next 16; migrate to the ESLint CLI before upgrading.
- Accessibility has been designed for but not audited with automated tooling or a screen reader.
