# CLAUDE.md — Municipal Permit & Zoning Intelligence Engine (Hexagonal Architecture)

> **📌 Metro Pivot (2026-12-05):** Phase 1 priority changed from the
> Legistar/PDF plan below to a Dallas OpenData missing-permit-join pipeline.
> Read **[docs/METRO_PIVOT.md](./docs/METRO_PIVOT.md) first** — it explains
> what changed, why, and what's still accurate here (most of this file —
> the guardrails, hexagonal mandate, and Phase 2/3 roadmap all still
> apply). This file's directory structure and Phase 1 steps below describe
> the *original* Legistar-first plan, now a secondary/future adapter.

## 1. Mission & Architectural Mandate
You are a Principal Data & Distributed Systems Architect. Build an AI-powered, zero-consumer-PII B2B Municipal Intelligence platform that ingests both unstructured local government records (Planning & Zoning packets, City Council agendas) and structured open-data permit feeds, extracts/joins structured commercial development intelligence, joins records with public corporate property ownership data, and pushes filtered 7:00 AM alerts to B2B subscribers.

**Core Architectural Principle — Hexagonal Architecture (Ports & Adapters):**
- **Strict Separation of Core vs. Infrastructure:** `domain/` and `engine/` must contain ZERO framework, database, cloud-storage, or HTTP client imports. All external dependencies (storage, scrapers, LLMs, state enrichment, email/webhooks) must sit behind Python `Protocol` interfaces defined in `domain/ports.py`.
- **Controlled Rollout Ready:** The codebase runs with **Neon (serverless PostgreSQL) + Local Disk + CLI** with zero Docker/Redis/frontend bloat, while allowing a 1-line config swap to **Cloudflare R2 + Resend + FastAPI** in Phase 2 without rewriting any business logic. (SQLite is still supported for fully-offline local dev — see `persistence/db.py`.)

---

## 2. Non-Negotiable Engineering Guardrails

1. **Zero Consumer PII:** Strictly ingest, store, and process public commercial properties, zoning cases, building permits, and corporate/LLC business entities. Never collect, store, or process individual consumer/homeowner PII. Subscriber billing and payment methods live 100% in Stripe.


2. **Config-Driven Multi-City & Multi-State Scale:** Never hardcode city URLs, portal selectors, or state lookup rules in Python logic. Every jurisdiction is defined declaratively in `configs/cities/*.yaml` and `configs/states/*.yaml`.

3. **Immutable Raw Artifact Store + SHA-256 Deduplication:** Every fetched PDF or HTML document must be hashed (`SHA-256`) and persisted via the `ArtifactStore` port (`data/raw/{state}/{city}/{date}/`) before parsing. Unchanged artifacts must be skipped automatically, and stored artifacts must be replayable when extraction prompts are upgraded.

4. **Two-Stage Cost-Controlled Extraction Funnel:** Never pass an entire 150-page municipal PDF blindly to an LLM.
   - **Stage A (Deterministic Triage — $0):** Use `PyMuPDF` to split PDFs by page and score each page via keyword/regex rules (`commercial`, `PD-`, `SUP`, `rezoning`, `sq ft`, `acres`, `site plan`, `variance`). Discard zero-score pages.
   - **Stage B (LLM Structured Extraction):** Send only high-signal page windows (+/- 1 context page) to the LLM with strict Pydantic v2 output validation and token/cost logging.

5. **Anti-Hallucination & Verbatim Grounding:** Every extracted project must include `source_url`, `source_page_numbers`, and an exact `verbatim_quote` from the document. If a field (e.g., `parcel_id`, `acreage`, `valuation`) is not explicitly stated in the text, return `None`—never guess or infer.

6. **Document State Machine:** Every artifact transitions through states: `FETCHED` → `TRIAGED` → `EXTRACTED` → `ENRICHED` → `SCORED` → `ARCHIVED`. Replay/rescore commands must walk documents backward without re-fetching. Store `fetch_timestamp`, `fetch_etag`, `fetch_status_code` in `RawArtifact`.

7. **Portal Resilience & Change Detection:**
   - Implement exponential backoff + circuit breaker for connectors (avoid hammering flaky municipal portals).
   - Detect "changed artifact, same URL" via hash mismatch; log fetch_etag to spot HTTP 304 (not changed) vs. 200 (changed).
   - If artifact hash ≠ previous fetch: decide (re-extract or treat as new).

8. **Concurrency & Idempotency:** Each document fetch is a transaction: hash → store → extract → update status. Query for artifacts with status = `TRIAGED` to resume extraction. Use SQLAlchemy transactions to ensure atomicity per document.

9. **Cost Tracking & Budget Enforcement:** Log LLM tokens + cost per extraction. Support budget caps per trade vertical (e.g., "Data Center extractions: max $2/project"). Skip extraction if cost would exceed budget.

---

## 3. Core Domain Schema (`domain/models.py`)

### ExtractedProject
`ExtractedProject` must validate strictly with Pydantic v2:
- `case_or_permit_id`: `str` (e.g., `PD-214R11-C` or `PLSUP 2026-117`)
- `jurisdiction`: `str` (e.g., `Coppell, TX`)
- `stage`: `Literal["PRE_PERMIT_ZONING", "PLAT_SITE_PLAN", "PERMIT_FILED", "PERMIT_APPROVED", "REGULATORY_RULE_CHANGE"]`
- `project_title`: `str`
- `site_address_or_intersection`: `str`
- `parcel_id`: `Optional[str]`
- `acreage`: `Optional[float]`
- `building_sqft`: `Optional[int]`
- `estimated_valuation_usd`: `Optional[float]`
- `applicant_or_consultant`: `Optional[str]`
- `trade_triggers`: `list[str]` (normalized tags: `COMMERCIAL_PAVING`, `EXTERIOR_LIGHTING`, `MEDICAL_BUILD_OUT`, `COMMERCIAL_HVAC`, `ELECTRICAL_UPGRADE`, `EV_INFRASTRUCTURE`, `ROOFING`, `GREASE_TRAP_KITCHEN`, `DATA_CENTER_INDUSTRIAL`)
- `hidden_constraints_and_notes`: `str` (critical fine print from staff reports, e.g., *"Restaurants prohibited; retail and medical offices only; 30-ft buffer"*)
- `verbatim_quote`: `str` (exact substring from source text proving the extraction)
- `source_url`: `str`
- `source_page_numbers`: `list[int]`
- `confidence_score`: `float` (`0.0` to `1.0`)

### SubscriberFilter
```python
class SubscriberFilter(BaseModel):
    subscriber_id: str
    jurisdictions: list[str]  # ["Coppell, TX", "Carrollton, TX"]
    trade_verticals: list[str]  # ["COMMERCIAL_PAVING", "EV_INFRASTRUCTURE"]
    min_acreage: float | None = None
    min_valuation_usd: float | None = None
    keywords_include: list[str] = []
    keywords_exclude: list[str] = []

class DigestPreference(BaseModel):
    subscriber_id: str
    alert_time: str = "07:00"  # 7:00 AM UTC
    frequency: Literal["daily", "weekly"] = "daily"
    format: Literal["html", "json"] = "html"

class CostLog(BaseModel):
    project_id: str
    llm_model: str
    base_tokens_input: int
    base_tokens_output: int
    usd_cost: float
    timestamp: datetime
```

### Metro Permit Pipeline Models (PermitFiling, Project, TradeLead)

Added for the Dallas Metro pivot — a separate, address-centric flow from
`ExtractedProject` above. Full field definitions live in `domain/models.py`
(don't duplicate them here; they drift). Summary:

- `PermitFiling` — one raw permit row from a structured source (Dallas
  OpenData, TDLR TABS), already classified with `trade` and
  `is_building_permit` by the connector.
- `Project` — `PermitFiling` rows grouped by `engine.address_normalizer.normalize_address()`.
- `TradeLead` — raised by `engine.permit_joiner` when a `Project` has a
  building permit with no matching watched-trade permit in the detection
  window. `trade` is one of `TradeVertical` (now includes `PLUMBING`).

See [docs/METRO_PIVOT.md](./docs/METRO_PIVOT.md) for the full rationale.

---

## 4. Monorepo Directory Structure

Repo root is one level above this file — see root `00-START-HERE.md` for
the full monorepo (this `backend/` directory + `frontend/`). Paths below
are relative to `backend/`. ✅ = implemented, 📝 = planned (Legistar path).

```text
backend/
├── CLAUDE.md                           # This prompt (the constitution)
├── README.md                           # Setup + CLI examples
├── pyproject.toml                      # Dependencies (Python 3.12+)
├── .env.example                        # Config template (Neon DATABASE_URL)
├── docs/
│   ├── METRO_PIVOT.md                  # ✅ Read this first — Phase 1 priority change
│   ├── ARCHITECTURE.md
│   └── PHASE_1_CHECKLIST.md
│
├── configs/
│   ├── states/
│   │   └── tx.yaml                     # State-level CAD & SOS enrichment config
│   └── cities/
│       ├── tx_dallas_metro.yaml        # ✅ Dallas OpenData + TDLR TABS source config
│       ├── tx_coppell.yaml             # 📝 Coppell portal type, agenda URLs
│       └── tx_carrollton.yaml          # 📝 Carrollton portal type, agenda URLs
│
├── src/municipal_intel/
│   ├── domain/
│   │   ├── models.py                   # ✅ RawArtifact/ExtractedProject (Legistar) + PermitFiling/Project/TradeLead (metro)
│   │   ├── ports.py                    # ✅ ArtifactStore, PortalConnector, PermitDataSource, etc.
│   │   └── errors.py                   # ✅ Custom exceptions
│   │
│   ├── engine/
│   │   ├── address_normalizer.py       # ✅ Deterministic address → join key
│   │   ├── permit_joiner.py            # ✅ Missing-trade-permit detection (the core IP)
│   │   ├── pipeline.py                 # 📝 Legistar state machine + orchestration
│   │   ├── base_scorer.py              # 📝 Deterministic scoring (always same output)
│   │   ├── subscriber_scorer.py        # 📝 Personalized scoring (per subscriber)
│   │   └── cost_tracker.py             # 📝 LLM spend tracking + budget enforcement
│   │
│   ├── adapters/
│   │   ├── storage/
│   │   │   ├── local_disk.py           # 📝 Phase 1: Local SHA-256 store
│   │   │   └── r2_object.py            # 📝 Phase 3: Cloudflare R2
│   │   │
│   │   ├── connectors/
│   │   │   ├── dallas_opendata.py      # ✅ Verified Socrata client + missing-permit classification
│   │   │   ├── tdlr_tabs.py            # ⚠️  Scaffolded, NOT verified (see file docstring)
│   │   │   ├── legistar.py             # 📝 Legistar portal adapter
│   │   │   ├── web_agenda.py           # 📝 Generic HTML agenda discovery
│   │   │   └── resilience.py           # 📝 Circuit breaker + exponential backoff
│   │   │
│   │   ├── extractors/
│   │   │   ├── page_triage.py          # 📝 PyMuPDF + keyword scoring
│   │   │   ├── llm_extractor.py        # 📝 Structured extraction (Claude/Gemini)
│   │   │   └── extraction_cache.py     # 📝 Cache extracted results
│   │   │
│   │   ├── enrichers/
│   │   │   ├── base_enricher.py        # 📝 Protocol + null implementation
│   │   │   ├── tx_cad_sos.py           # 📝 Texas CAD + Comptroller resolver
│   │   │   └── property_resolver.py    # 📝 Fuzzy address → parcel matching
│   │   │
│   │   └── notifiers/
│   │       ├── html_digest.py          # 📝 Phase 1: HTML file
│   │       ├── email_digest.py         # 📝 Phase 2: Resend
│   │       └── webhook.py              # 📝 Phase 3: Subscriber webhooks
│   │
│   ├── persistence/
│   │   ├── db.py                       # ✅ SQLAlchemy engine setup (Neon Postgres)
│   │   ├── tables.py                   # ✅ ORM models (Project/PermitFiling/TradeLead)
│   │   └── repository.py               # ✅ MetroRepository data access layer
│   │
│   └── cli.py                          # ✅ run-metro, leads, upsert-tenant, tenant-leads | 📝 run-city, extract-local, replay, digest
│
├── tests/
│   ├── test_address_normalizer.py      # ✅
│   ├── test_permit_joiner.py           # ✅
│   ├── test_dallas_opendata_connector.py  # ✅
│   ├── fixtures/
│   │   ├── sample_permit.pdf
│   │   ├── golden_extractions.json     # Hand-labeled truth set
│   │   └── conftest.py                 # Pytest fixtures
│   │
│   ├── test_domain_models.py           # Schema validation
│   ├── test_page_triage.py             # Deterministic scoring
│   ├── test_llm_extraction.py          # Extraction + grounding (real Claude on fixtures)
│   ├── test_pipeline.py                # End-to-end: fetch → extract → score
│   ├── test_subscriber_scoring.py      # Personalized scoring
│   └── test_cost_tracking.py           # Budget enforcement
│
└── docs/
    ├── ARCHITECTURE.md                 # Technical deep-dive
    ├── PHASE_1_CHECKLIST.md           # What's in MVP
    ├── PORTAL_CONNECTORS.md           # How to add new city
    └── COST_OPTIMIZATION.md           # LLM cost controls
```

---

## 5. Controlled Phased Build Instructions

**Phase 1 — Metro Pivot (core implementation done; live database ingestion pending — see [docs/METRO_PIVOT.md](./docs/METRO_PIVOT.md)):**
1. `domain/models.py` + `domain/ports.py`: `PermitFiling`, `Project`, `TradeLead`, `PermitDataSource`.
2. `engine/address_normalizer.py` + `engine/permit_joiner.py`: deterministic join + missing-permit detection.
3. `adapters/connectors/dallas_opendata.py`: verified Socrata client (dataset `e7gq-4sah`).
4. `adapters/connectors/tdlr_tabs.py`: scaffolded, not verified — do not wire into launch.
5. `persistence/{db,tables,repository}.py`: Neon Postgres via SQLAlchemy 2.0.
6. `configs/cities/tx_dallas_metro.yaml`, `cli.py` (`run-metro`, `leads`).
7. Tests: `test_address_normalizer.py`, `test_permit_joiner.py`, `test_dallas_opendata_connector.py`.

Execute strictly one phase at a time below this point. Verify tests pass before moving forward:

**Phase 1-Legistar (📝 future adapter — not current priority; see docs/METRO_PIVOT.md for why):**
1. Scaffold directory structure, `pyproject.toml`, `domain/models.py`, `domain/ports.py`, `persistence/` (SQLite).
2. Implement `LocalDiskStore`, `PageTriageFilter`, `StructuredLLMExtractor`, `HtmlFileNotifier`, `base_scorer.py`, and `engine/pipeline.py`.
3. Create `configs/cities/tx_coppell.yaml` and `configs/cities/tx_carrollton.yaml`.
4. Provide working `cli.py` supporting both live city runs (`run-city tx_coppell`) and offline local PDF testing (`extract-local path/to/packet.pdf --city tx_coppell`).
5. Hand-label 10–15 PDF fixtures; create golden-truth test set.
6. Pytest suite: schema validation, page triage determinism, extraction + grounding, pipeline end-to-end.

**Phase 2 (Entity Enrichment + Subscriber Personalization — Only after Phase 1 passes tests):**
1. Implement `adapters/enrichers/tx_cad_sos.py` behind `EntityEnricher` protocol.
2. Implement `subscriber_scorer.py` (personalized scoring per `SubscriberFilter`).
3. Add `DigestPreference` model and subscription DB schema.
4. Implement `email_digest.py` (Resend integration, Phase 3 preparation).

**Phase 3 (Production Pilot Swap — Only after Phase 2 is validated):**
1. Add `r2_object.py` storage adapter (Postgres/Neon already in place as of the metro pivot).
2. Add `ResendEmailNotifier`, FastAPI endpoints for Stripe webhooks.
3. Add cost-tracking dashboard (view spend per trade, per city, per subscriber).
4. Deploy to production with real subscribers.

**Coding Standards:**
- Python 3.12+ with strict type annotations (`mypy --strict`).
- Structured JSON logging (use `logging.json` or similar).
- Never swallow network or parsing failures; always re-raise or log and fail loudly.
- Clear docstrings on all public methods.
- Include README with exact setup commands and CLI examples.

---

## 6. What We're Explicitly NOT Doing in Phase 1

> These exclusions describe the original Legistar/PDF roadmap, not the
> current Metro Phase 1 pivot. The current Phase 1 does use Neon PostgreSQL
> and the `run-metro` CLI; see [docs/METRO_PIVOT.md](./docs/METRO_PIVOT.md).

- No FastAPI/HTTP server (use CLI only).
- No Stripe integration (use CSV export for manual invoicing).
- No PostgreSQL (SQLite is enough).
- No Resend email (use HTML files).
- No R2 object storage (local disk is enough).
- No web UI (CLI is the UI).
- No decision-maker verification (Phase 2).

This keeps Phase 1 **focused, testable, and shippable in 8–10 weeks**.

---

## 7. Success Metrics (How We Know Phase 1 Works)

By end of Phase 1:
- [ ] Extract ≥95% of commercial projects from Coppell + Carrollton 2-week permit packets
- [ ] Zero hallucinations in `verbatim_quote` field (100% grounded in source text)
- [ ] Page triage achieves ≥90% precision (discard 90% of pages, keep 90% of relevant pages)
- [ ] LLM cost ≤$0.10 per project (batch of 50 projects < $5)
- [ ] Pipeline is deterministic: same PDF + same triage rules = same extraction
- [ ] CLI commands work without errors: `run-city tx_coppell`, `extract-local sample.pdf`, `replay`, `digest`
- [ ] Pytest suite passes with no skipped tests
- [ ] Manual validation on 10 fixtures: confidence scores correlate with actual accuracy

---

## 8. Glossary

| Term | Definition |
|------|-----------|
| **RawArtifact** | Immutable PDF/HTML document from municipal portal, hashed & stored |
| **ExtractedProject** | Structured data: case ID, address, acreage, trade triggers, etc., extracted from RawArtifact |
| **TriagedPages** | High-signal pages identified by keyword/regex scoring (Stage A) |
| **SubscriberFilter** | Trade, jurisdiction, budget constraints for a B2B subscriber |
| **EnrichedLead** | ExtractedProject + property owner, decision-maker details (Phase 2+) |
| **Digest** | 7:00 AM email/file of filtered projects for a subscriber |
| **Trade Trigger** | Normalized tag: COMMERCIAL_PAVING, HVAC, EV_INFRASTRUCTURE, etc. |
| **Verbatim Quote** | Exact text from source proving the extraction (anti-hallucination) |
| **Stage Machine State** | FETCHED, TRIAGED, EXTRACTED, ENRICHED, SCORED, ARCHIVED |

