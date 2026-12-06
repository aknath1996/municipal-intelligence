# Metro Pivot — Dallas OpenData + Missing-Permit Detection

**Status:** Phase 1 priority, core code implemented 2026-12-05; live Neon
ingestion is not yet verified. Supersedes nothing —
the original Legistar/Coppell+Carrollton plan (see [PHASE_1_CHECKLIST.md](./PHASE_1_CHECKLIST.md))
remains valid as a future adapter for cities without open permit data; it is
simply no longer the first thing being built.

## Why

A strategy session (Google AI Mode) that started as "how do I get Coppell
permits approved" evolved into: the highest-value, fastest-to-ship signal
for trade contractors isn't LLM-extracting zoning PDFs for one small
suburb — it's joining a metro's own structured permit feed against itself to
find buildings with a permit **filed** but a trade permit **missing**
(e.g. a building/finish-out permit with no mechanical permit yet = an
un-bid HVAC job).

This beats the original Legistar/PDF plan for an initial launch on:
- **Speed**: structured JSON in, no PDF triage or per-document LLM call.
- **Reliability**: the core signal is a deterministic join, not an
  LLM extraction — zero hallucination risk on what subscribers pay for.
- **Volume**: one city (Coppell) is too thin to demo; Dallas's own permit
  feed alone produces commercial permits across the whole city immediately.

## What changed vs. the original CLAUDE.md

| | Original plan | Metro pivot (this doc) |
|---|---|---|
| Primary data source | Legistar portal (PDF agendas/packets) | Dallas OpenData (Socrata API) |
| Primary technique | Two-stage LLM extraction (`ExtractedProject`) | Deterministic address join (`PermitFiling` → `Project` → `TradeLead`) |
| LLM role | Core extraction of every document | None in the launch path (reserved for future scope summaries) |
| Geography | Coppell + Carrollton | City of Dallas (see coverage caveat below) |

The original `RawArtifact`/`ExtractedProject`/`PortalConnector`/
`DocumentExtractor` models and the Legistar connector plan are **untouched**
and still documented — they're just not Phase 1 priority anymore.

## Verified facts this implementation is grounded in

Verified live on 2026-12-05 (do not re-derive these without re-checking,
but also don't trust them blindly forever — Socrata datasets can change):

- Dataset: **City of Dallas Building Permits**, Socrata dataset id
  `e7gq-4sah`, resource URL
  `https://www.dallasopendata.com/resource/e7gq-4sah.json`.
- Fields: `permit_number`, `permit_type`, `issued_date` (⚠️ a **text**
  column, observed format `MM/DD/YY`, not a native timestamp — the connector
  queries month/year windows with explicit year suffixes, paginates results,
  then verifies parsed dates client-side), `mapsco`, `contractor`, `value`, `area`,
  `work_description`, `land_use`, `street_address`, `zip_code`.
- Real `permit_type` values confirmed via `$select=distinct permit_type`,
  e.g. `"Building (BU) Commercial  Finish Out"` (building/base permit) vs.
  `"Commercial Mechanical Permit"` (HVAC trade permit) — this pairing is
  exactly the missing-permit signal. Full classification table in
  `adapters/connectors/dallas_opendata.py`.
- Live API check also confirmed recent records use `issued_date` values such
  as `12/04/26`; a naive text range returned dates from multiple years.
  The connector now constrains both the `YY` suffix and month-local date
  bounds, then paginates each month window.
- The numeric `value` field contains dollar-scale examples (e.g.
  `1,760,300` for a commercial permit and `150,000` for a commercial
  alteration), supporting the configured `$100,000` building-permit
  threshold. Rows with unknown or below-threshold building values are
  excluded, but trade-permit rows are retained regardless of value so a
  low-value matching trade filing does not generate a false missing-permit
  lead.
- A live 180-day sample (2026-12-05) returned 10,655 commercial rows,
  including 2,291 classified building permits. Only 27 building rows had a
  reported valuation; 26 met the `$100,000` cutoff and produced 74 candidate
  missing-trade leads (25 HVAC, 25 electrical, 24 plumbing). Including
  unvalued building permits would have produced 3,352 candidate leads, so
  these counts support keeping the known-value cutoff for the initial pilot.
  Leads are candidates for review, not confirmed unpermitted work.

## Coverage caveat — this is not "Dallas County" yet

The Dallas OpenData feed only covers permits issued by the **City of
Dallas**. Dallas County contains ~30 other municipalities (Carrollton,
Irving, Garland, Plano, Coppell, etc.), each permitting independently. True
county-wide coverage requires one verified connector per city. The
hexagonal `PermitDataSource` port exists precisely so additional cities can
be added without touching `engine/permit_joiner.py`.

## TDLR TABS — early-stage signal (verified 2026-12-05)

The TABS search page is a jQuery DataTables grid whose server endpoint is
`POST /TABS/Search/SearchProjects` (form-encoded DataTables params; filters
`LocationCity` — Dallas = `415` — and `RegistrationDateBegin/End`). It
returns JSON but no street address, so `adapters/connectors/tdlr_tabs.py`
fetches each candidate's public detail page
(`/TABS/Search/Project/{ProjectNumber}`) for the location, scope and square
footage. Contact names/phones on that page are intentionally not ingested.
Placeholder locations such as "Various Locations" are skipped.

TABS registrations (required for most commercial work >= $50K) usually
precede the city building permit, so they are used two ways:

- **Enrichment** — registrations join Dallas permits by normalized address;
  until a building permit exists they supply the project's value and size.
- **Early-stage leads** — a registration >= $100K with no city building
  permit raises `EARLY_TDLR_REGISTRATION` leads for each watched trade not
  yet permitted. Lead ids match the later `MISSING_TRADE_PERMIT` leads, so
  when the building permit lands the same lead advances stage.

## Tenant lead delivery

Leads reach customers through `tenant_subscriptions` (trades, optional ZIP
list, minimum priority), applied after every `run-metro` by
`MetroRepository.assign_leads_to_tenants()`; it links matching active leads
and unlinks ones that stop matching. Manage tenants with
`municipal-intel upsert-tenant`; check a customer's RLS-scoped view with
`municipal-intel tenant-leads` (uses the `municipal_app` role).

## Repo layout change

All backend code now lives under `backend/` (mirroring `frontend/`):
`backend/src/municipal_intel/`, `backend/configs/`, `backend/tests/`,
`backend/data/`, `backend/pyproject.toml`, `backend/.env.example`,
`backend/CLAUDE.md`, `backend/README.md`, `backend/docs/`.

## Database change

Primary database is now **Neon** (serverless Postgres) instead of local
SQLite, matching ProjectAsha/asha-ui's provider. Neon speaks the standard
Postgres wire protocol, so this is a connection-string change
(`sslmode=require`) via `psycopg`/SQLAlchemy — no Neon-specific SDK. See
`backend/.env.example` and `persistence/db.py`.
Use a **separate Neon project** for Municipal Intelligence; do not reuse
ProjectAsha's production credentials, project, branch, or database. The
backend now has an initial SQL migration with separate `municipal_app`
(tenant-scoped, read-only) and `municipal_ingest` (restricted data-pipeline)
roles, removes their default Neon administrator membership, enables forced
RLS, and creates tenant membership/lead-link tables. Missing user identity
fails closed. Apply the migration using the Neon owner in SQL Editor, then
run `migrations/verify_rls.sql` to test no-context and cross-tenant
isolation. Keep owner credentials out of `backend/.env`;
`DATABASE_URL` is the app role and `INGEST_DATABASE_URL` is the ingestion
role. No live Neon connection or RLS execution has yet been verified.

The CLI no longer creates database tables automatically. See the Neon
provisioning checklist in `backend/README.md` and the SQL files in
`backend/migrations/`.

## New domain model (additive, not a replacement)

- `PermitFiling` — one raw ingested permit row, already classified with a
  `trade` tag and `is_building_permit` flag by the connector.
- `Project` — permit filings grouped by normalized address.
- `TradeLead` — raised when a `Project` has a building permit with no
  matching trade permit (HVAC, Electrical, Plumbing) within a configurable
  window (default: 5–180 days since the building permit).

See `engine/address_normalizer.py` (address → join key) and
`engine/permit_joiner.py` (the grouping + detection logic, fully unit
tested in `tests/test_permit_joiner.py`).

## How to run it

```bash
cd backend
pip install -e ".[dev]"
cp .env.example .env   # fill in your Neon DATABASE_URL
municipal-intel run-metro tx_dallas_metro
municipal-intel leads --trade COMMERCIAL_HVAC
```
