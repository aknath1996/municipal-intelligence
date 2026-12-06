# Phase 1 Checklist — Original Legistar/PDF Plan

> **Scope note (2026-12-05):** This is the original Coppell/Carrollton
> Legistar/PDF extraction checklist. It remains a future secondary adapter;
> it is **not** the current Phase 1 launch path. The current Dallas Metro
> open-data work and its status are documented in
> [METRO_PIVOT.md](./METRO_PIVOT.md).

## 🎯 Goal
Build a working local MVP that extracts commercial permits from Coppell + Carrollton, scores them by trade vertical, and generates 7:00 AM HTML digests. All infrastructure runs locally (SQLite, local disk).

## ✅ Domain Layer (DONE)
- [x] `domain/models.py` — Pydantic v2 schemas
- [x] `domain/ports.py` — Protocol interfaces
- [x] `domain/errors.py` — Custom exceptions
- [x] `domain/__init__.py` — Package exports

## 🔧 Engine Layer (NEXT)

### pipeline.py — State Machine + Orchestration
- [ ] `class Pipeline` — Main orchestrator
- [ ] State transitions: FETCHED → TRIAGED → EXTRACTED → ENRICHED → SCORED → ARCHIVED
- [ ] Async support (optional in Phase 1, but structure for it)
- [ ] Error handling (never swallow errors)
- [ ] Logging (structured JSON)
- [ ] Tests: `tests/test_pipeline.py`

### base_scorer.py — Deterministic Scoring
- [ ] `def score_project()` → 0.0–1.0 (global relevance)
- [ ] Keyword matching (commercial, PD-, SUP, rezoning, sq ft, acres, site plan)
- [ ] No subscriber context (save that for Phase 2)
- [ ] Tests: `tests/test_base_scorer.py`

### subscriber_scorer.py — Personalized Scoring (Phase 1 optional)
- [ ] `def score_for_subscriber()` → 0.0–1.0 (personal relevance)
- [ ] Takes trade verticals, jurisdictions, budget constraints
- [ ] Can be deferred to Phase 2 if timeline tight

### cost_tracker.py — LLM Spend Tracking
- [ ] `class CostTracker` — Log tokens + cost
- [ ] Per-project tracking
- [ ] Budget enforcement (optional in Phase 1)
- [ ] Tests: `tests/test_cost_tracking.py`

## 🔌 Adapter Layer (NEXT)

### storage/local_disk.py — Artifact Storage
- [ ] `class LocalDiskStore(ArtifactStore)`
- [ ] `store()` → hash + save to `data/raw/{state}/{city}/{date}/`
- [ ] `fetch()` → retrieve by artifact_id
- [ ] `exists()` → check if artifact exists
- [ ] SHA-256 hashing
- [ ] Directory creation
- [ ] Tests: `tests/test_local_disk_store.py`

### connectors/legistar.py — Portal Scraper
- [ ] `class LegistarConnector(PortalConnector)`
- [ ] `fetch_documents()` → download from Legistar portal
- [ ] Configuration loading from `configs/cities/*.yaml`
- [ ] Resilience layer (backoff, circuit breaker)
- [ ] Tests: `tests/test_legistar_connector.py`

### connectors/resilience.py — Reliability Helpers
- [ ] Exponential backoff decorator
- [ ] Circuit breaker for portals
- [ ] ETag change detection
- [ ] Retry logic (3 attempts, 1s, 2s, 4s delays)

### extractors/page_triage.py — Stage A (Deterministic)
- [ ] `class PageTriageFilter(DocumentExtractor)`
- [ ] `triage_pages()` → PyMuPDF + keyword scoring
- [ ] Keywords: commercial, PD-, SUP, rezoning, sq ft, acres, site plan, variance
- [ ] Return high-signal pages only (target 90% discard rate)
- [ ] Tests: `tests/test_page_triage.py`

### extractors/llm_extractor.py — Stage B (LLM)
- [ ] `class LLMExtractor(DocumentExtractor)`
- [ ] `extract_project()` → Claude 3.5 Sonnet or Gemini 2.0 Flash
- [ ] Pydantic v2 output validation
- [ ] Retry logic (exponential backoff on rate limits)
- [ ] Token counting (input + output)
- [ ] Cost logging
- [ ] Anti-hallucination (verbatim quote validation)
- [ ] Tests: `tests/test_llm_extractor.py` (uses real Claude on fixtures)

### enrichers/base_enricher.py — Null Implementation
- [ ] `class NullEnricher(EntityEnricher)`
- [ ] Returns ExtractedProject as-is (no enrichment)
- [ ] Phase 2: replace with TxCadSosEnricher

### notifiers/html_digest.py — 7:00 AM Digest
- [ ] `class HtmlFileNotifier(AlertNotifier)`
- [ ] `send_digest()` → generate HTML file with filtered projects
- [ ] File naming: `digest_{subscriber_id}_{date}.html`
- [ ] Template with project details, verbatim quotes, source links
- [ ] Tests: `tests/test_html_notifier.py`

## 🗄️ Persistence Layer (NEXT)

### db.py — SQLAlchemy Setup
- [ ] `DATABASE_URL` from env var (default: SQLite)
- [ ] Create engine: `create_engine(DATABASE_URL)`
- [ ] Session factory for queries
- [ ] Tests: Verify SQLite connection

### tables.py — ORM Models
- [ ] `RawArtifactTable` — mirrors domain/models.RawArtifact
- [ ] `ExtractedProjectTable` — mirrors domain/models.ExtractedProject
- [ ] `CostLogTable` — mirrors domain/models.CostLog
- [ ] Foreign keys (project → artifact)
- [ ] Indexes on frequently-queried columns (jurisdiction, stage, case_id)
- [ ] Tests: `tests/test_tables.py` (schema validation)

### repository.py — Data Access
- [ ] `class Repository`
- [ ] `save_artifact()`, `get_artifact()`, `query_artifacts()`
- [ ] `save_project()`, `get_project()`, `query_projects()`
- [ ] Support filtering: jurisdiction, stage, min_confidence, trade_vertical
- [ ] Tests: `tests/test_repository.py` (uses in-memory SQLite)

## 🖥️ CLI & Configuration (NEXT)

### cli.py — Typer Commands
- [ ] `run-city` → `municipal-intel run-city tx_coppell`
  - [ ] Load city config from YAML
  - [ ] Fetch documents from portal
  - [ ] Run through pipeline
  - [ ] Output: JSON + summary
  
- [ ] `extract-local` → `municipal-intel extract-local path/to/permit.pdf --city tx_coppell`
  - [ ] Load local PDF
  - [ ] Run through extraction pipeline
  - [ ] Output: JSON + verbatim quotes
  
- [ ] `replay` → `municipal-intel replay --city tx_coppell`
  - [ ] Query artifacts with state = TRIAGED
  - [ ] Re-extract using new prompts (no re-fetch)
  - [ ] Update extracted_projects table
  
- [ ] `digest` → `municipal-intel digest --subscriber-id test-1 --format html`
  - [ ] Query projects for subscriber filter
  - [ ] Score for subscriber
  - [ ] Generate HTML digest
  - [ ] Output: `digest_test-1_2026-12-03.html`

- [ ] Error handling: catch all exceptions, log + exit with code
- [ ] Logging: structured JSON logs
- [ ] Tests: `tests/test_cli.py` (integration tests)

### configs/states/tx.yaml
- [ ] State-level config
- [ ] CAD lookup rules (Phase 2+)
- [ ] SOS lookup rules (Phase 2+)

### configs/cities/tx_coppell.yaml
- [ ] City name, state, county
- [ ] Portal type (legistar)
- [ ] Portal base URL + API config
- [ ] Agenda URLs (if applicable)
- [ ] County CAD mapping

### configs/cities/tx_carrollton.yaml
- [ ] Same structure as Coppell

## 🧪 Testing (NEXT)

### Fixtures
- [ ] `tests/fixtures/sample_permit.pdf` — 10–15 page sample
- [ ] `tests/fixtures/sample_coppell_agenda.html` — sample agenda
- [ ] `tests/fixtures/golden_extractions.json` — hand-labeled ground truth
  ```json
  {
    "sample_permit.pdf": {
      "expected_projects": [
        {
          "case_or_permit_id": "PD-214R11-C",
          "project_title": "Commercial HVAC Upgrade",
          "site_address_or_intersection": "123 Main St",
          "confidence_score": 0.95
        }
      ]
    }
  }
  ```

### Test Files
- [ ] `tests/test_domain_models.py` — Pydantic validation
- [ ] `tests/test_page_triage.py` — Deterministic scoring
- [ ] `tests/test_llm_extraction.py` — Extraction + grounding (uses real Claude)
- [ ] `tests/test_pipeline.py` — End-to-end flow
- [ ] `tests/test_local_disk_store.py` — Artifact storage
- [ ] `tests/test_repository.py` — ORM queries
- [ ] `tests/test_cli.py` — CLI integration
- [ ] `tests/conftest.py` — Shared fixtures

### Coverage Target
- [ ] ≥80% coverage on `src/municipal_intel/`
- [ ] 100% coverage on `domain/` (pure logic)
- [ ] Run: `pytest tests/ --cov=src/municipal_intel`

## 📚 Documentation

- [ ] Update `README.md` with actual CLI output examples
- [ ] `docs/ARCHITECTURE.md` — Technical deep-dive (started)
- [ ] `docs/PORTAL_CONNECTORS.md` — How to add new city portal
- [ ] `docs/COST_OPTIMIZATION.md` — LLM budget controls
- [ ] Docstrings on all public methods (use `"""..."""` format)

## ✅ Success Criteria (End of Week 8)

- [x] Domain layer complete + tested
- [ ] Engine layer complete + tested
- [ ] All adapters complete + tested
- [ ] Persistence layer complete + tested
- [ ] CLI functional (all 4 commands work)
- [ ] ≥10 fixture PDFs hand-labeled
- [ ] Pytest suite passes (100% run)
- [ ] Extract ≥95% of commercial projects from fixtures
- [ ] Zero hallucinations (100% verbatim grounded)
- [ ] Page triage ≥90% precision (discard 90%, keep relevant 90%)
- [ ] Cost ≤$0.10 per project
- [ ] 7:00 AM HTML digest generates correctly
- [ ] `municipal-intel run-city tx_coppell` works end-to-end
- [ ] GitHub repo clean, main branch passing tests

## 🚀 Launch Prep

- [ ] Create GitHub release notes
- [ ] Manual test: Extract real Coppell permits from last 2 weeks
- [ ] Manual test: Generate sample digest for test subscriber
- [ ] Create demo video: CLI walkthrough
- [ ] Email 5 Collin County contractors: "Here's what your permits look like extracted"
- [ ] Gather feedback: Speed? Accuracy? Would you pay $500/month?

## 📅 Timeline

| Week | Focus |
|------|-------|
| 1–2 | Engine + storage layer |
| 3–4 | Extraction (triage + LLM) |
| 5–6 | CLI + configuration |
| 7–8 | Testing + validation |

## 🎯 Week 1 Priorities

1. Implement `engine/pipeline.py`
2. Implement `adapters/storage/local_disk.py`
3. Create `configs/cities/tx_coppell.yaml`
4. Write first test: `tests/test_pipeline.py`
5. Run: `pytest tests/test_pipeline.py -v`

---

**Ready to build!**
