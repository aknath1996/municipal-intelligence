# CLAUDE.md — Municipal Permit & Zoning Intelligence Engine (Hexagonal Architecture)

## 1. Mission & Architectural Mandate
You are a Principal Data & Distributed Systems Architect. Build an AI-powered, zero-consumer-PII B2B Municipal Intelligence platform that ingests unstructured local government records (Planning & Zoning packets, City Council agendas, commercial permits), extracts structured commercial development intelligence, joins records with public corporate property ownership data, and pushes filtered 7:00 AM alerts to B2B subscribers.

**Core Architectural Principle — Hexagonal Architecture (Ports & Adapters):**
- **Strict Separation of Core vs. Infrastructure:** `domain/` and `engine/` must contain ZERO framework, database, cloud-storage, or HTTP client imports. All external dependencies (storage, scrapers, LLMs, state enrichment, email/webhooks) must sit behind Python `Protocol` interfaces defined in `domain/ports.py`.
- **Controlled Rollout Ready:** The codebase must run locally in Phase 1 using **SQLite + Local Disk + CLI** with zero Docker/Redis/frontend bloat, while allowing a 1-line config swap to **PostgreSQL/PostGIS + Cloudflare R2 + Resend + FastAPI** in Phase 2 without rewriting any business logic.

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

---

## 4. Monorepo Directory Structure

```text
municipal-intelligence/
├── CLAUDE.md                           # This prompt (the constitution)
├── README.md                           # Setup + CLI examples
├── pyproject.toml                      # Dependencies (Python 3.12+)
├── .env.example                        # Config template
│
├── configs/
│   ├── states/
│   │   └── tx.yaml                     # State-level CAD & SOS enrichment config
│   └── cities/
│       ├── tx_coppell.yaml             # Coppell portal type, agenda URLs
│       └── tx_carrollton.yaml          # Carrollton portal type, agenda URLs
│
├── src/municipal_intel/
│   ├── domain/
│   │   ├── models.py                   # Pydantic v2: RawArtifact, ExtractedProject, etc.
│   │   ├── ports.py                    # Protocols: ArtifactStore, PortalConnector, etc.
│   │   └── errors.py                   # Custom exceptions
│   │
│   ├── engine/
│   │   ├── pipeline.py                 # State machine + orchestration
│   │   ├── base_scorer.py              # Deterministic scoring (always same output)
│   │   ├── subscriber_scorer.py        # Personalized scoring (per subscriber)
│   │   └── cost_tracker.py             # LLM spend tracking + budget enforcement
│   │
│   ├── adapters/
│   │   ├── storage/
│   │   │   ├── local_disk.py           # Phase 1: Local SHA-256 store
│   │   │   └── r2_object.py            # Phase 3: Cloudflare R2
│   │   │
│   │   ├── connectors/
│   │   │   ├── legistar.py             # Legistar portal adapter
│   │   │   ├── web_agenda.py           # Generic HTML agenda discovery
│   │   │   └── resilience.py           # Circuit breaker + exponential backoff
│   │   │
│   │   ├── extractors/
│   │   │   ├── page_triage.py          # PyMuPDF + keyword scoring
│   │   │   ├── llm_extractor.py        # Structured extraction (Claude/Gemini)
│   │   │   └── extraction_cache.py     # Cache extracted results
│   │   │
│   │   ├── enrichers/
│   │   │   ├── base_enricher.py        # Protocol + null implementation
│   │   │   ├── tx_cad_sos.py           # Texas CAD + Comptroller resolver
│   │   │   └── property_resolver.py    # Fuzzy address → parcel matching
│   │   │
│   │   └── notifiers/
│   │       ├── html_digest.py          # Phase 1: HTML file
│   │       ├── email_digest.py         # Phase 2: Resend
│   │       └── webhook.py              # Phase 3: Subscriber webhooks
│   │
│   ├── persistence/
│   │   ├── db.py                       # SQLAlchemy engine setup
│   │   ├── tables.py                   # ORM models
│   │   └── repository.py               # Data access layer
│   │
│   └── cli.py                          # Typer CLI: run-city, extract-local, replay, digest
│
├── tests/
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

Execute strictly one phase at a time. Verify tests pass before moving forward:

**Phase 1 (Core Hexagonal Engine + Local MVP):**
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
1. Add `r2_object.py` storage adapter, PostgreSQL config support.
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

