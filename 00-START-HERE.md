# 📖 Municipal Intelligence Engine — Complete Project Summary

**Everything you need is in this repository.**

> **Current project status (2026-12-05):** The active backend is in
> [`backend/`](./backend/). Phase 1 has pivoted to Dallas OpenData and
> deterministic missing-trade-permit detection; Neon is the planned primary
> database. Start with [`backend/README.md`](./backend/README.md) and
> [`backend/docs/METRO_PIVOT.md`](./backend/docs/METRO_PIVOT.md). The
> Coppell/Carrollton Legistar plan and the rest of this older summary are
> historical guidance, not the current launch checklist. Live Neon ingestion
> has not yet been verified.

---

## 🔗 GitHub Repository
**https://github.com/aknath1996/municipal-intelligence**

Domain: **minlane.com**

---

## 📂 What's Here

### 📋 Documentation (Read These First)

1. **[CLAUDE.md](./CLAUDE.md)** ⭐ **START HERE**
   - System prompt (non-negotiable guardrails)
   - Core architectural mandate
   - Domain schema reference
   - Phased build instructions
   - Success metrics

2. **[LAUNCH.md](./LAUNCH.md)** — Project kickoff summary
   - What's complete (domain models, ports, architecture)
   - 8-week implementation timeline
   - Business model ($500/mo, 97% gross margin)
   - Competitive advantages

3. **[README.md](./README.md)** — Quick start guide
   - Installation steps
   - CLI commands (`run-city`, `extract-local`, `replay`, `digest`)
   - Architecture overview
   - Configuration instructions

4. **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)** — Deep technical dive
   - Hexagonal architecture explained
   - Layer responsibilities (domain, engine, adapters, persistence)
   - Data flow visualization
   - Testing strategy
   - Cost optimization

5. **[docs/PHASE_1_CHECKLIST.md](./docs/PHASE_1_CHECKLIST.md)** — Implementation roadmap
   - Week-by-week breakdown
   - Per-file checklist
   - Success criteria
   - Testing targets

---

### 🏗️ Code Structure

```
municipal-intelligence/
│
├── 📋 Configuration Files
│   ├── pyproject.toml              # Python 3.12+, dependencies
│   ├── .env.example                # API keys template
│   └── .gitignore                  # Git exclusions
│
├── 📚 Documentation
│   ├── CLAUDE.md                   # System prompt (read first!)
│   ├── LAUNCH.md                   # Project summary
│   ├── README.md                   # Quick start
│   └── docs/
│       ├── ARCHITECTURE.md         # Technical deep-dive
│       └── PHASE_1_CHECKLIST.md   # Implementation roadmap
│
└── 💻 Source Code (Ready for Implementation)
    └── src/municipal_intel/
        ├── domain/                 ✅ COMPLETE
        │   ├── models.py           # Pydantic v2 schemas
        │   ├── ports.py            # Protocol interfaces
        │   ├── errors.py           # Custom exceptions
        │   └── __init__.py
        │
        ├── engine/                 📝 READY
        │   ├── pipeline.py         # State machine + orchestration
        │   ├── base_scorer.py      # Deterministic scoring
        │   ├── subscriber_scorer.py # Personalized scoring
        │   └── cost_tracker.py     # LLM spend tracking
        │
        ├── adapters/               📝 READY
        │   ├── storage/
        │   │   ├── local_disk.py   # Phase 1 (local storage)
        │   │   └── r2_object.py    # Phase 3 (Cloudflare R2)
        │   │
        │   ├── connectors/
        │   │   ├── legistar.py     # Legistar portal
        │   │   ├── web_agenda.py   # HTML agenda discovery
        │   │   └── resilience.py   # Circuit breaker + backoff
        │   │
        │   ├── extractors/
        │   │   ├── page_triage.py  # Stage A (deterministic, $0)
        │   │   ├── llm_extractor.py # Stage B (LLM, selective)
        │   │   └── extraction_cache.py # Result caching
        │   │
        │   ├── enrichers/
        │   │   ├── base_enricher.py # Null implementation
        │   │   ├── tx_cad_sos.py   # Texas CAD + SOS (Phase 2)
        │   │   └── property_resolver.py # Fuzzy matching
        │   │
        │   └── notifiers/
        │       ├── html_digest.py  # Phase 1 (HTML files)
        │       ├── email_digest.py # Phase 2 (Resend)
        │       └── webhook.py      # Phase 3 (Subscriber webhooks)
        │
        ├── persistence/            📝 READY
        │   ├── db.py               # SQLAlchemy setup
        │   ├── tables.py           # ORM models
        │   └── repository.py       # Data access layer
        │
        ├── cli.py                  📝 READY
        └── __init__.py
```

---

## 🎯 Quick Reference

### Key Files to Read (In Order)

1. **[CLAUDE.md](./CLAUDE.md)** — System prompt (the law)
2. **[docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)** — Why hexagonal?
3. **[src/municipal_intel/domain/models.py](./src/municipal_intel/domain/models.py)** — All data schemas
4. **[src/municipal_intel/domain/ports.py](./src/municipal_intel/domain/ports.py)** — All interfaces
5. **[README.md](./README.md)** — CLI examples

### Commands You'll Use

```bash
# Install
pip install -e ".[dev]"

# Run extraction for Coppell
municipal-intel run-city tx_coppell

# Extract from local PDF
municipal-intel extract-local path/to/permit.pdf --city tx_coppell

# Generate digest
municipal-intel digest --subscriber-id test-1 --format html

# Run tests
pytest tests/ -v
```

---

## 🚀 Implementation Timeline (8 Weeks)

| Week | What | File(s) |
|------|------|---------|
| **1–2** | Engine + storage | `engine/pipeline.py`, `adapters/storage/local_disk.py` |
| **3–4** | Extraction (triage + LLM) | `adapters/extractors/page_triage.py`, `llm_extractor.py` |
| **5–6** | CLI + config | `cli.py`, `configs/cities/*.yaml` |
| **7–8** | Testing + validation | `tests/`, golden fixtures |

**See [docs/PHASE_1_CHECKLIST.md](./docs/PHASE_1_CHECKLIST.md) for detailed week-by-week breakdown.**

---

## 💡 Architecture at a Glance

```
Domain Layer (Pure Logic)
  ↓
Engine Layer (Orchestration)
  ↓
Adapter Layer (Implementations)
  ↓
Persistence Layer (Database)
```

**Why?** Swap any component without touching business logic.
- Phase 1: SQLite + LocalDisk + CLI
- Phase 2: Same code, add entity enrichment
- Phase 3: Same code, upgrade to PostgreSQL + R2 + FastAPI

---

## 💰 Business Model

| Metric | Value |
|--------|-------|
| **Subscriber Price** | $500/month |
| **LLM Cost** | $12/month (hybrid: Gemini triage + Claude extraction) |
| **Gross Margin** | 97% |
| **Break-even** | 7 paying subscribers |
| **Target Churn** | 10–20% (vs. Shovels: 60–70%) |
| **CAC Payback** | 2–3 months |

---

## ✨ Competitive Advantages

| Factor | Shovels | You |
|--------|---------|-----|
| **Alerts/week** | 100 (95% noise) | 7 (85% signal) |
| **Relevance** | Low | High |
| **CAC Payback** | 12–18 months | 2–3 months |
| **Gross Margin** | 40% | 97% |

**You optimize for CAC payback, not market share.** Dominate Collin County → expand to 5 cities → $300K+ ARR by month 12.

---

## 🎓 Key Concepts

### Hexagonal Architecture
- **Domain** = pure business logic (testable, infrastructure-agnostic)
- **Adapters** = concrete implementations (swappable, replaceable)
- **Ports** = Protocol interfaces (define contracts)

### Two-Stage Extraction
- **Stage A (Triage):** Deterministic, local, $0 (PyMuPDF keyword scoring)
- **Stage B (Extraction):** Selective LLM, $0.08–0.12 per project

### Anti-Hallucination
- Every extraction must include `verbatim_quote` from source text
- If field not explicitly stated in document → return `None`
- Never guess, infer, or assume

### State Machine
Document lifecycle: `FETCHED` → `TRIAGED` → `EXTRACTED` → `ENRICHED` → `SCORED` → `ARCHIVED`

---

## 📊 Configuration

### Environment Variables
```bash
ANTHROPIC_API_KEY=sk-ant-...        # Claude API
GOOGLE_API_KEY=...                   # Gemini API
DATABASE_URL=sqlite:///municipal_intel.db  # SQLite (default)
LOG_LEVEL=INFO
```

### City Configuration
```yaml
# configs/cities/tx_coppell.yaml
city: Coppell
state: TX
county: Dallas
portal_type: legistar
portal_config:
  base_url: https://coppelltexas.legistar.com
  client_id: "..."
```

---

## 🧪 Testing

### Golden Fixtures
Hand-labeled ground-truth PDFs for validation:
- 10–15 sample permit packets
- Expected extraction results
- Verbatim quotes for grounding

### Test Suite
- **Unit tests** (domain models, scoring, storage)
- **Integration tests** (extraction with real Claude)
- **End-to-end tests** (full pipeline)

**Target:** ≥80% coverage, 100% on domain/

---

## 🔐 Non-Negotiable Guardrails

1. ✅ **Zero consumer PII** — Only public commercial properties
2. ✅ **Config-driven** — Cities in YAML, not Python
3. ✅ **Immutable artifacts** — Every PDF hashed + stored before parsing
4. ✅ **Two-stage extraction** — Deterministic triage + selective LLM
5. ✅ **Verbatim grounding** — Every extraction cites its source
6. ✅ **State machine** — Track document lifecycle
7. ✅ **Portal resilience** — Circuit breaker + ETag detection
8. ✅ **Concurrency-safe** — Resume from last artifact, never re-fetch
9. ✅ **Cost tracking** — Log LLM spend, enforce budgets

---

## 🎯 Success Criteria (End of Phase 1)

- ✅ Extract ≥95% of commercial projects
- ✅ Zero hallucinations (100% verbatim grounded)
- ✅ Page triage ≥90% precision
- ✅ Cost ≤$0.10 per project
- ✅ All 4 CLI commands functional
- ✅ Pytest suite passes (≥80% coverage)
- ✅ 7:00 AM HTML digest generates correctly
- ✅ Manual validation on 2 weeks of real Coppell permits

---

## 🚀 Launch Checklist

- [x] Domain layer complete
- [x] Architecture documented
- [x] System prompt finalized
- [x] GitHub repo created & pushed
- [ ] Week 1–2: Implement engine + storage
- [ ] Week 3–4: Implement extraction
- [ ] Week 5–6: Implement CLI + config
- [ ] Week 7–8: Test + validate
- [ ] Email 20 contractors: "See your permits before competitors"
- [ ] Close first paying customer

---

## 📧 Resources

| Resource | Link |
|----------|------|
| **GitHub Repo** | https://github.com/aknath1996/municipal-intelligence |
| **Domain** | minlane.com |
| **System Prompt** | [CLAUDE.md](./CLAUDE.md) |
| **Architecture** | [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) |
| **Checklist** | [docs/PHASE_1_CHECKLIST.md](./docs/PHASE_1_CHECKLIST.md) |

---

## 🎉 You're Ready

**All scaffolding is complete.** Domain models, architecture, system prompt, documentation.

**Next step:** Implement Week 1 (engine + storage).

**Questions?** Read [CLAUDE.md](./CLAUDE.md) first, then [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md).

---

**Last updated:** 2026-12-03  
**Status:** ✅ Phase 1 Kickoff Complete

