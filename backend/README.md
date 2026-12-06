# Municipal Intelligence Engine

**AI-powered B2B municipal permit intelligence platform.** Phase 1 priority
is the Dallas Metro missing-permit pipeline: ingests structured open-data
permit feeds (Dallas OpenData), joins them by address to detect buildings
with a permit filed but no trade permit (HVAC/Electrical/Plumbing), and
surfaces them as leads. See [docs/METRO_PIVOT.md](./docs/METRO_PIVOT.md)
for the full rationale. The original plan — ingesting unstructured
Planning & Zoning packets/Council agendas via Legistar — remains documented
as a future adapter for cities without open permit data.

**Domain:** minlane.com  
**GitHub:** aknath1996/municipal-intelligence (this is the `backend/` of the monorepo — see `../frontend/` for the Next.js UI)  
**Architecture:** Hexagonal (Ports & Adapters)  
**Database:** Neon (serverless PostgreSQL)  
**Status:** Phase 1 Dallas connector + joiner implemented; Neon/live ingestion not yet verified

---

## 📋 Quick Start

### Prerequisites

- Python 3.12+
- Git
- A [Neon](https://neon.tech) Postgres project (free tier works)
- Anthropic API key (for Claude 3.5 Sonnet) — only needed for the future Legistar/LLM path
- Google API key (for Gemini 2.0 Flash) — only needed for the future Legistar/LLM path

### Installation

```bash
git clone https://github.com/aknath1996/municipal-intelligence.git
cd municipal-intelligence/backend
python -m venv venv
source venv/bin/activate  # or `venv\Scripts\activate` on Windows
pip install -e ".[dev]"
```

### Neon database setup

Create a **new Neon project** for Municipal Intelligence in the MINLANE
organization. Do not create a branch or database inside ProjectAsha. Use a
region close to the application host; if hosting is not selected yet, AWS
US East (N. Virginia) is a reasonable default for this US-only pilot.

Create two separate Neon login roles with least-privilege access. Do not create
them with **Add role** in the Neon Console: Console-created roles join
`neon_superuser`, and the project-owner role cannot revoke that membership.
Use the Neon CLI from the linked project/branch instead:

- `municipal_app` — tenant-scoped read-only access enforced by RLS.
- `municipal_ingest` — reads and writes shared permit/project/lead data for
  trusted ingestion and internal CLI operations.

```bash
neon roles create --name municipal_app --access read_only --database neondb --schema public
neon roles create --name municipal_ingest --access read_write --database neondb --schema public
```

The initial migration verifies these roles have no elevated attributes and do
not inherit `neon_superuser`, removes Neon CLI default table grants, and grants
only the access needed for each role. Neon-managed role attributes must be
provisioned with the CLI; the migration does not try to change them. Keep
Neon’s project-owner role for migrations only.
In Neon SQL Editor, connected as the owner, run
[`migrations/0001_initial_schema_and_rls.sql`](./migrations/0001_initial_schema_and_rls.sql),
[`migrations/0002_tenant_subscriptions_and_lead_stage.sql`](./migrations/0002_tenant_subscriptions_and_lead_stage.sql),
[`migrations/0003_ui_subscription_and_project_name.sql`](./migrations/0003_ui_subscription_and_project_name.sql),
[`migrations/0004_lead_status_and_geocoding.sql`](./migrations/0004_lead_status_and_geocoding.sql),
[`migrations/0005_self_serve_company_and_trial.sql`](./migrations/0005_self_serve_company_and_trial.sql)
and then
[`migrations/0006_public_stats.sql`](./migrations/0006_public_stats.sql)
once each. Then run [`migrations/verify_rls.sql`](./migrations/verify_rls.sql);
it inserts temporary test rows, switches to the restricted app role, checks
that unset identity sees no rows and tenant A cannot see tenant B, then rolls
back all test data.

Copy `.env.example` to `.env` and set each variable to the pooled connection
string for its matching Neon role. Never put the owner connection string in
the application environment:

```bash
cp .env.example .env
```

```env
DATABASE_URL=postgresql+psycopg://municipal_app:...@ep-example-pooler.region.aws.neon.tech/neondb?sslmode=require
INGEST_DATABASE_URL=postgresql+psycopg://municipal_ingest:...@ep-example-pooler.region.aws.neon.tech/neondb?sslmode=require
ANTHROPIC_API_KEY=sk-ant-...
GOOGLE_API_KEY=...
LOG_LEVEL=INFO
```

The migrations create shared source tables plus `tenants`,
`tenant_memberships`, `tenant_subscriptions`, and `tenant_trade_leads`.
Customers see only leads explicitly linked to a tenant where their
authenticated user is a member. The application must set
`app.current_user_id` transaction-locally from a verified server-side
identity before querying tenant leads; never trust a user ID supplied
directly by a client. Each lead build assigns active leads to tenants
whose subscription (trades, optional ZIP codes, minimum priority) matches.

### CLI Commands

#### Run the Dallas Metro missing-permit pipeline (Phase 1 priority)

```bash
municipal-intel run-metro tx_dallas_metro
```

This runs two independent stages (each can also run alone):
1. **Fetch** (`municipal-intel fetch-metro tx_dallas_metro`): pull each
   configured source (city permit feeds, the Collin appraisal district, TDLR
   TABS registrations) and store what it returned. A source that fails keeps
   its last successful data; the others still save.
2. **Build** (`municipal-intel build-leads tx_dallas_metro`): from stored data
   only (no source calls), group filings by normalized address into
   `Project`s, raise `MISSING_TRADE_PERMIT` / `EARLY_TDLR_REGISTRATION` /
   `NEW_COMMERCIAL_PERMIT` leads, score them, and assign leads to matching
   tenant subscriptions. Rerun it any time scoring or lead rules change.

```bash
municipal-intel leads --trade COMMERCIAL_HVAC --min-priority 50
```

#### Manage tenants

```bash
municipal-intel upsert-tenant --name "Minlane Demo" --user-id admin@minlane.com \
  --trades COMMERCIAL_HVAC,ELECTRICAL_UPGRADE,PLUMBING [--zip-codes 75201,75225] [--min-priority 50]
municipal-intel tenant-leads --tenant-id <uuid> --user-id admin@minlane.com
```

`upsert-tenant` is idempotent by tenant name. `tenant-leads` reads through
the RLS-restricted `municipal_app` role, so it shows exactly what that
customer can see.

#### Legistar path (📝 planned, not implemented — see docs/METRO_PIVOT.md)

#### Run extraction for a city

```bash
municipal-intel run-city tx_coppell
```

This will:
1. Fetch documents from Coppell city portal (Legistar)
2. Hash and store raw artifacts
3. Triage pages (Stage A: deterministic scoring)
4. Extract projects (Stage B: LLM extraction)
5. Score by trade vertical
6. Output digest

#### Extract from a local PDF

```bash
municipal-intel extract-local path/to/permit_packet.pdf --city tx_coppell
```

#### Replay extraction with new prompts

```bash
municipal-intel replay --city tx_coppell --extraction-model claude-3.5-sonnet
```

Replay uses existing artifacts (no re-fetch) with updated extraction logic.

#### Generate 7:00 AM digest

```bash
municipal-intel digest --subscriber-id subscriber-1 --format html
```

Outputs `digest_subscriber-1_2026-12-03.html`.

---

## 🏗️ Architecture

### Hexagonal (Ports & Adapters)

**Domain** (`src/municipal_intel/domain/`)
- Pure business logic, zero external dependencies
- Models: `PermitFiling`, `Project`, `TradeLead` (metro pipeline) + `RawArtifact`, `ExtractedProject`, `SubscriberFilter` (Legistar pipeline, planned)
- Protocols: `PermitDataSource` (metro) + `ArtifactStore`, `PortalConnector`, `DocumentExtractor` (Legistar, planned)

**Engine** (`src/municipal_intel/engine/`)
- `address_normalizer.py` + `permit_joiner.py`: metro missing-permit detection (implemented, unit tested)
- `pipeline.py`, `base_scorer.py`, `subscriber_scorer.py`, `cost_tracker.py`: Legistar orchestration/scoring (planned)

**Adapters** (`src/municipal_intel/adapters/`)
- **Connectors:** `dallas_opendata.py` (verified schema and client; live ingestion not yet verified), `tdlr_tabs.py` (scaffolded, NOT verified — see file docstring), `legistar.py`/`web_agenda.py` (planned)
- **Storage/Extractors/Enrichers/Notifiers:** planned (Legistar/LLM path)

**Persistence** (`src/municipal_intel/persistence/`)
- SQLAlchemy 2.0 ORM
- Neon (serverless PostgreSQL) — `DATABASE_URL` in `.env`; SQLite still works for fully offline dev

---

## 📊 Data Flow

### Metro pipeline (implemented; Neon not yet verified)

```
1. PermitDataSource (DallasOpenDataConnector)
   ↓
2. PermitFiling (classified: trade + is_building_permit)
   ↓
3. engine.permit_joiner: group by normalized address → Project
   ↓
4. Missing-permit detection → TradeLead (deterministic, no LLM)
   ↓
5. MetroRepository → Neon (projects / permits_and_filings / trade_leads)
```

### Legistar pipeline (planned)

```
1. PortalConnector (Legistar)
   ↓
2. ArtifactStore (hash, store raw PDF)
   ↓
3. DocumentExtractor:
   a. Triage (PyMuPDF page scoring, Stage A: $0)
   b. Extract (LLM, Stage B: Claude/Gemini, selective)
   ↓
4. ExtractedProject (Pydantic v2 validated, verbatim grounded)
   ↓
5. EntityEnricher (Phase 2: CAD + SOS lookup)
   ↓
6. Scorer (trade-vertical + subscriber-specific)
   ↓
7. AlertNotifier (7:00 AM HTML/email digest)
```

---

## 🎯 Phase 1 Goals

**Metro pipeline (implemented and verified live against Neon — see [docs/METRO_PIVOT.md](./docs/METRO_PIVOT.md)):**
- ✅ Verified Dallas OpenData schema and missing-permit join logic
- ✅ Deterministic, fully unit-tested `engine/permit_joiner.py`
- ✅ `run-metro`/`leads`/`upsert-tenant`/`tenant-leads` CLI verified end to end on Neon with RLS
- ✅ TDLR TABS wired in as an early-stage signal (verified live endpoint)

**Legistar pipeline (📝 planned, future adapter):**
- [ ] Extract ≥95% of commercial projects from Coppell + Carrollton
- [ ] Zero hallucinations (100% verbatim grounded)
- [ ] Page triage ≥90% precision (discard 90%, keep relevant 90%)
- [ ] Cost ≤$0.10 per project
- [ ] CLI functional (`run-city`, `extract-local`, `replay`, `digest`)

---

## 📁 Configuration

### Metro Config (`configs/cities/tx_dallas_metro.yaml`) — live

```yaml
metro: Dallas Metro
state: TX
permit_sources:
  - id: tx_dallas_opendata
    connector: dallas_opendata
    jurisdiction: "Dallas, TX"
    zip_codes: null  # no filter = full City of Dallas coverage
    # Building-permit cutoff only; trade rows are kept for matching.
    min_valuation_usd: 100000
    lookback_days: 180
missing_permit_detection:
  watched_trades: [COMMERCIAL_HVAC, ELECTRICAL_UPGRADE, PLUMBING]
  min_days_since_building_permit: 5
  max_days_since_building_permit: 180
```

### City Config (`configs/cities/tx_coppell.yaml`) — planned (Legistar)

```yaml
city: Coppell
state: TX
county: Dallas
portal_type: legistar

portal_config:
  base_url: https://coppelltexas.legistar.com
  client_id: "..."
  
agendas:
  - type: planning_commission
    url_pattern: https://coppelltexas.legistar.com/Calendar.aspx?ID=131
    
enrichment:
  county_cad:
    api_url: https://...
    api_key: "..."
```

### State Config (`configs/states/tx.yaml`)

```yaml
state: TX
enrichment:
  cad_lookup:
    enabled: true
  sos_lookup:
    enabled: true
  comptroller_lookup:
    enabled: true
```

---

## 🧪 Testing

```bash
pytest tests/ -v
pytest tests/ --cov=src/municipal_intel  # Coverage report
pytest tests/test_llm_extraction.py -v   # Extraction + grounding tests (uses real Claude)
```

### Fixtures

Hand-labeled ground truth in `tests/fixtures/golden_extractions.json`:

```json
{
  "sample_permit.pdf": {
    "expected_projects": [
      {
        "case_or_permit_id": "PD-214R11-C",
        "project_title": "Commercial HVAC Upgrade",
        "confidence_score": 0.95
      }
    ]
  }
}
```

---

## 💰 Cost Model

**Per PDF** (Phase 1):
- Stage A (triage): $0 (deterministic, local)
- Stage B (extraction): ~$0.08–0.12 (12 pages × 3K tokens @ $3/1M)

**Monthly** (50 PDFs/day × 30 days):
- LLM: $120–180
- Infrastructure: $0 (SQLite + local disk)
- **Total: ~$150/month**

**Subscriber economics:**
- Price: $500/month
- LLM cost: $12/subscriber/month
- **Gross margin: ~97%**

---

## 🚀 Phase 2 (Entity Enrichment + Subscription)

After Phase 1 passes all tests:

1. Implement `adapters/enrichers/tx_cad_sos.py`
2. Add SubscriberFilter + DigestPreference models
3. Implement email delivery (Resend)
4. Add database schema for subscriptions

---

## 🔐 Security & Compliance

- **Zero consumer PII:** Only public commercial properties, zoning, permits, corporate entities
- **Subscriber billing:** Stripe handles all payment data (never touched by this system)
- **API keys:** Use `.env` (never commit `ANTHROPIC_API_KEY`, `GOOGLE_API_KEY`)
- **Verbatim grounding:** Every extraction must include source URL + page numbers + exact quote

---

## 📧 Support

Questions? Open an issue on GitHub or email aknath@minlane.com.

---

## 📄 License

MIT
