# 🎉 Project Launch Summary

**Municipal Intelligence Engine — Phase 1 Kickoff**

## Repository
- **GitHub:** https://github.com/aknath1996/municipal-intelligence
- **Status:** Scaffolded, main branch pushed
- **Initial commit:** "Phase 1 scaffold: hexagonal architecture, domain models, CLI structure"

---

## ✅ What's Complete

### Architecture Decisions Locked In
- ✅ **Hexagonal** (Ports & Adapters)
- ✅ **LLM Strategy:** Hybrid (Gemini for triage, Claude for extraction)
- ✅ **Database (Phase 2):** AWS RDS PostgreSQL
- ✅ **Storage (Phase 2):** Cloudflare R2
- ✅ **Domain:** minlane.com
- ✅ **Phase 1 Scope:** Local SQLite + CLI (no frontend, no FastAPI yet)

### Domain Models Complete
- `RawArtifact` — immutable document storage with state machine
- `ExtractedProject` — verbatim grounded, anti-hallucination
- `SubscriberFilter` — B2B preferences
- `DigestPreference` — 7:00 AM alert delivery
- `CostLog` — LLM spend tracking
- `EnrichedProject` — corporate owner details (Phase 2+)

### Ports (Protocol Interfaces) Complete
- `ArtifactStore` — swappable storage
- `PortalConnector` — swappable portal scrapers
- `DocumentExtractor` — deterministic triage + LLM extraction
- `EntityEnricher` — CAD + SOS lookup
- `Scorer` — trade-vertical + subscriber-specific scoring
- `AlertNotifier` — digest delivery
- `Repository` — data persistence

---

## 📋 System Prompt (CLAUDE.md)

The system prompt includes:
1. **8 Non-Negotiable Guardrails** (zero PII, config-driven, immutable artifacts, two-stage extraction, verbatim grounding, state machine, resilience, concurrency)
2. **Core Domain Schema** (ExtractedProject fields, SubscriberFilter, CostLog)
3. **Directory Structure** (complete, ready for implementation)
4. **Phased Build Instructions** (Phase 1, 2, 3 roadmap)
5. **Success Metrics** (testable Phase 1 completion criteria)
6. **Glossary** (terminology)

---

## 🎯 8-Week Implementation Plan

### Week 1–2: Core Engine
- [ ] `engine/pipeline.py` — State machine + orchestration
- [ ] `engine/base_scorer.py` — Deterministic scoring
- [ ] `adapters/storage/local_disk.py` — SHA-256 artifact store

### Week 3–4: Extraction
- [ ] `adapters/extractors/page_triage.py` — PyMuPDF + keyword scoring
- [ ] `adapters/extractors/llm_extractor.py` — Claude/Gemini extraction
- [ ] `persistence/db.py` + `tables.py` — SQLAlchemy ORM

### Week 5–6: CLI + Configuration
- [ ] `cli.py` — Typer CLI (run-city, extract-local, replay, digest)
- [ ] `configs/cities/tx_coppell.yaml` and `configs/cities/tx_carrollton.yaml`
- [ ] City connector adapters

### Week 7–8: Testing + Validation
- [ ] Hand-label 10–15 PDF fixtures
- [ ] Pytest suite (schema, triage, extraction, pipeline)
- [ ] Manual validation: extract 2 weeks of Coppell permits
- [ ] Generate sample 7:00 AM HTML digest

---

## 💰 Business Model

| Metric | Value |
|--------|-------|
| **Subscriber Price** | $500/month |
| **LLM Cost** | $12/month (hybrid triage) |
| **Gross Margin** | 97% |
| **Break-even** | 7 paying subscribers |
| **CAC Payback** | 2–3 months |

---

## 🚀 Why This Wins

| Factor | Shovels | You |
|--------|---------|-----|
| **Coverage** | 50 states (noise) | Collin County (signal) |
| **Alerts/week** | 100 (95% irrelevant) | 7 (85%+ relevant) |
| **Customer LTV** | $15K/24mo | $80K/24mo |
| **CAC Payback** | 12–18 months | 2–3 months |
| **Churn** | 60–70% | 10–20% |
| **Gross Margin** | 40% | 97% |

---

## 📊 Phase 1 Success Criteria

By end of Week 8:
- ✅ Extract ≥95% of commercial projects
- ✅ Zero hallucinations (100% verbatim grounded)
- ✅ Page triage ≥90% precision
- ✅ Cost ≤$0.10 per project
- ✅ CLI functional (run-city, extract-local, replay, digest)
- ✅ Pytest suite passes
- ✅ 7:00 AM HTML digest generates correctly

---

## 📁 Repository Structure

```
municipal-intelligence/
├── CLAUDE.md                  # System prompt (the law)
├── README.md                  # Quick start + CLI examples
├── LAUNCH.md                  # This file
├── pyproject.toml             # Python 3.12+, dependencies
├── .env.example               # Configuration template
├── .gitignore                 # Git exclusions
│
├── src/municipal_intel/
│   ├── domain/                ✅ DONE
│   │   ├── models.py
│   │   ├── ports.py
│   │   ├── errors.py
│   │   └── __init__.py
│   │
│   ├── engine/                📝 Ready for impl
│   │   ├── pipeline.py
│   │   ├── base_scorer.py
│   │   ├── subscriber_scorer.py
│   │   └── cost_tracker.py
│   │
│   ├── adapters/              📝 Ready for impl
│   │   ├── storage/
│   │   ├── connectors/
│   │   ├── extractors/
│   │   ├── enrichers/
│   │   └── notifiers/
│   │
│   ├── persistence/           📝 Ready for impl
│   │   ├── db.py
│   │   ├── tables.py
│   │   └── repository.py
│   │
│   └── cli.py                 📝 Ready for impl
│
├── configs/
│   ├── states/tx.yaml         📝 Ready for impl
│   └── cities/
│       ├── tx_coppell.yaml    📝 Ready for impl
│       └── tx_carrollton.yaml 📝 Ready for impl
│
├── tests/
│   ├── fixtures/              📝 Ready: golden_extractions.json
│   ├── test_*.py              📝 Ready for impl
│   └── conftest.py            📝 Ready for impl
│
└── docs/
    ├── ARCHITECTURE.md        📝 Ready for impl
    ├── PHASE_1_CHECKLIST.md   📝 Ready for impl
    ├── PORTAL_CONNECTORS.md   📝 Ready for impl
    └── COST_OPTIMIZATION.md   📝 Ready for impl
```

---

## 🔐 Read Before Every Code Change

1. **Zero Consumer PII** — Only public commercial properties
2. **Config-driven Scale** — Cities in YAML, not Python
3. **Immutable Artifacts** — Every PDF hashed + stored before parsing
4. **Two-Stage Extraction** — $0 triage + selective LLM
5. **Verbatim Grounding** — Every extraction cites its source
6. **State Machine** — FETCHED → TRIAGED → EXTRACTED → ENRICHED → SCORED → ARCHIVED
7. **Portal Resilience** — Circuit breaker + ETag change detection
8. **Concurrency-Safe** — Resume from last artifact, never re-fetch
9. **Cost Tracking** — Log LLM spend per trade, enforce budgets

---

## ✨ Next Steps

1. **Install dependencies:**
   ```bash
   cd municipal-intelligence
   python -m venv venv
   source venv/bin/activate  # or venv\Scripts\activate on Windows
   pip install -e ".[dev]"
   ```

2. **Review CLAUDE.md** — System prompt for all future work

3. **Week 1 implementation** — Start with `engine/pipeline.py`

4. **Business validation** — Email 20 Collin County contractors for feedback

---

## 🎯 Key Files to Read

- **`CLAUDE.md`** — System prompt (non-negotiable guardrails, Phase roadmap)
- **`README.md`** — Quick start, CLI commands, architecture overview
- **`src/municipal_intel/domain/models.py`** — All Pydantic schemas
- **`src/municipal_intel/domain/ports.py`** — All Protocol interfaces

---

## 📊 Competitive Advantage Summary

**You're not competing on data breadth (Shovels has nationwide coverage).**  
**You're competing on signal-to-noise ratio.**

- Shovels: 100 alerts/week, 95% irrelevant
- You: 7 alerts/week, 85%+ relevant

**Result:** Contractors actually close deals from your alerts. CAC payback: 2–3 months (vs. Shovels' 12–18 months).

---

## 📧 Support

- **GitHub:** https://github.com/aknath1996/municipal-intelligence
- **Domain:** minlane.com
- **Questions?** Check `CLAUDE.md` or open an issue

---

Ready to build. 🚀
