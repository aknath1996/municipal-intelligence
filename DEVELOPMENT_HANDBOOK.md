# Municipal Intelligence — Complete Development Handbook

**Last Updated:** December 3, 2026  
**Status:** Ready for Phase 1 Implementation  
**Version:** 1.0.0

---

## 📋 Executive Summary

You now have a **production-ready architecture** for Municipal Intelligence with:

✅ **Backend:** Hexagonal architecture (domain/engine/adapters isolation)  
✅ **Frontend:** World-class React 19 UI with no-scroll design  
✅ **AI Pipeline:** Cost-controlled LLM extraction with hallucination mitigation  
✅ **Testing:** 70/20/10 pyramid (unit/integration/E2E)  
✅ **Team Structure:** Skill-based modularization (ML/Backend/Frontend/QA)  
✅ **Modern Practices:** Type safety, immutable data, Pydantic + Zod mirrors

---

## 📚 Documentation Index

| Document | Purpose | Audience | Status |
|----------|---------|----------|--------|
| **[MODERN_DEV_BEST_PRACTICES.md](./docs/MODERN_DEV_BEST_PRACTICES.md)** | Full-stack architecture patterns, AI development practices, monitoring | All engineers | ✅ Complete |
| **[TESTING_STRATEGY.md](./docs/TESTING_STRATEGY.md)** | Unit/integration/E2E test suites, CI/CD matrix, coverage targets | QA + All | ✅ Complete |
| **[SKILL_BASED_MODULARIZATION.md](./docs/SKILL_BASED_MODULARIZATION.md)** | Team roles, code ownership, handoff points, communication protocol | All + PM | ✅ Complete |
| **[UI_STRATEGY.md](./docs/UI_STRATEGY.md)** | Frontend tech stack, design system, components | Frontend | ✅ Complete |
| **[UI_IMPLEMENTATION_PLAN.md](./UI_IMPLEMENTATION_PLAN.md)** | Week-by-week 8-week roadmap | Frontend + PM | ✅ Complete |
| **[PHASE_1_CHECKLIST.md](./docs/PHASE_1_CHECKLIST.md)** | Backend 8-week roadmap, deliverables | Backend + PM | ✅ Complete |
| **[ARCHITECTURE.md](./docs/ARCHITECTURE.md)** | High-level system design, data flow | All | ✅ Complete |
| **[CLAUDE.md](./CLAUDE.md)** | System prompt (backend constraints) | Backend + ML | ✅ Complete |

---

## 🏗️ Architecture at a Glance

### Backend (Python 3.12)

```
Hexagonal: domain/ (pure logic) ← engine/ (orchestration) ← adapters/ (swappable)

domain/
  ├── models.py         # Pydantic v2 (ExtractedProject, SubscriberFilter)
  ├── ports.py          # Protocol interfaces (ArtifactStore, DocumentExtractor)
  └── errors.py         # Standardized error codes

engine/
  ├── pipeline.py       # State machine (FETCHED → SCORED → ARCHIVED)
  ├── scorer.py         # Relevance scoring (1-10 per trade)
  └── cost_tracker.py   # Budget enforcement per trade vertical

adapters/
  ├── storage/          # ArtifactStore (local disk → S3/R2)
  ├── connectors/       # PortalConnector (Legistar, HTML scrapers)
  ├── extractors/       # DocumentExtractor (page triage $0 + LLM extraction $)
  ├── enrichers/        # EntityEnricher (CAD lookup, SOS)
  └── notifiers/        # AlertNotifier (email, webhooks, Resend)

persistence/
  └── db.py            # SQLAlchemy (SQLite default → Postgres swap)
```

### Frontend (Next.js 15 + React 19)

```
Components: atomic design (ui/ → layout/ → business/)
Hooks: data fetching & state management (TanStack Query)
Validation: Zod (mirrors backend Pydantic, runtime type safety)
Design: Tailwind, no-scroll single-viewport

app/
  ├── (auth)/          # Public auth pages
  ├── (marketing)/     # Public pages (landing, pricing)
  └── (dashboard)/     # Protected routes

components/
  ├── ui/              # Primitives
  ├── layout/          # Structural
  ├── business/        # Domain-specific
  └── forms/           # Input components

lib/
  ├── validators.ts    # Zod schemas (mirror Pydantic)
  ├── api-client.ts    # Fetch wrapper + error handling
  ├── hooks/           # React Query hooks
  └── utils/           # Formatting, constants
```

### AI Pipeline (Two-Stage Cost Control)

```
Stage A (Deterministic Triage, $0):
  PDF → PyMuPDF → Keyword/Regex scoring → Filter high-signal pages

Stage B (LLM Extraction, Cost-Tracked):
  High-signal pages → Claude API → Pydantic validation → Verbatim grounding
  
If budget exceeded: skip extraction, log warning
```

---

## 🎯 Development Phases

### Phase 1 (8 weeks, parallel frontend + backend)

**Backend:**
- ✅ Scaffold hexagonal structure, domain/models.py, domain/ports.py
- ✅ Implement LocalDiskStore, PageTriageFilter, LLMExtractor
- ✅ Build pipeline.py state machine, SQLite persistence
- ✅ Create CLI (run-city, extract-local, replay, digest)
- ✅ Passing pytest suite (domain logic + mocking)

**Frontend:**
- ✅ Next.js 15 + React 19 + Tailwind scaffold
- ✅ Clerk auth (sign-up, sign-in, 2FA)
- ✅ Dashboard layout (Navbar, Sidebar, responsive)
- ✅ PermitBrowser component (search, filter, export)
- ✅ Responsive design (mobile-first, no-scroll)
- ✅ Component tests + E2E with Playwright

**Deliverable:** Local MVP (SQLite + local disk + CLI) + working UI prototype

**Timeline:** December 3, 2026 → January 28, 2027

---

### Phase 2 (4 weeks)

**Backend:**
- ✅ Implement EntityEnricher (Texas CAD + Comptroller SOS lookup)
- ✅ Scoring logic (1-10 per trade vertical, suppress <7)
- ✅ FastAPI endpoints (read-only alerts, analytics)
- ✅ Stripe webhook integration (subscription updates)

**Frontend:**
- ✅ Subscription management UI (Stripe checkout)
- ✅ Alert digest (7:00 AM email preview)
- ✅ Analytics dashboard (permits by city, trade)

**Deliverable:** End-to-end B2B SaaS (can sell to brokers)

**Timeline:** January 28, 2027 → February 25, 2027

---

### Phase 3 (Ongoing)

**Backend:**
- ✅ PostgreSQL + PostGIS (geo queries)
- ✅ Cloudflare R2 (artifact storage)
- ✅ Resend (production email)
- ✅ Monitoring (Datadog, structured JSON logs)

**Frontend:**
- ✅ Advanced filters (map view, saved searches)
- ✅ Integrations (Slack, Teams webhooks)
- ✅ White-label dashboard

---

## 🛠️ Tech Stack

| Layer | Technology | Why |
|-------|-----------|-----|
| **Backend** | Python 3.12, FastAPI (Phase 2) | Type-safe, async, Pydantic for validation |
| **Frontend** | Next.js 15, React 19, Tailwind | Server-first rendering, app router, responsive |
| **Database** | SQLite (Phase 1) → PostgreSQL | Zero ops locally, then managed |
| **Storage** | Local disk (Phase 1) → R2 | Immutable artifacts, SHA-256 deduplication |
| **LLM** | Claude 3 API | Cost-controlled, structured extraction |
| **Auth** | Clerk | Passwordless, enterprise SSO, webhooks |
| **Email** | Resend (Phase 2) | Transactional email, easy templating |
| **Testing** | Pytest, Vitest, Playwright | Full-stack test automation |
| **CI/CD** | GitHub Actions | Pre-commit, PR, merge gates |
| **Monitoring** | Vercel Analytics + JSON logging | Performance + error tracking |

---

## ✅ Implementation Checklist

### Before Coding Starts

- [ ] Review MODERN_DEV_BEST_PRACTICES.md (all engineers)
- [ ] Review SKILL_BASED_MODULARIZATION.md (understand code ownership)
- [ ] Agree on Pydantic v2 schema (domain models)
- [ ] Agree on API contract (Zod validators match Pydantic)
- [ ] Set up GitHub (branch protection, CI/CD workflows)
- [ ] Provision dev environment (Python 3.12, Node 20, PostgreSQL)

### Backend (ML/AI + Core)

- [ ] Scaffold pyproject.toml, domain/, engine/, adapters/
- [ ] Implement Pydantic v2 models (ExtractedProject, SubscriberFilter)
- [ ] Implement Protocol interfaces (ArtifactStore, DocumentExtractor)
- [ ] Implement LocalDiskStore + SHA-256 deduplication
- [ ] Implement PageTriageFilter (PyMuPDF keyword scoring)
- [ ] Implement LLMExtractor (Claude API + verbatim grounding)
- [ ] Implement pipeline.py (state machine + orchestration)
- [ ] Implement SQLite persistence (SQLAlchemy)
- [ ] Write 100% coverage unit tests (domain logic)
- [ ] Write integration tests (port mocking)
- [ ] CLI: run-city, extract-local, replay, digest
- [ ] GitHub Actions CI: pytest + coverage
- [ ] README.md (setup + usage)

### Frontend

- [ ] Scaffold Next.js 15 + React 19 + Tailwind
- [ ] Implement Clerk auth (sign-up, sign-in, middleware)
- [ ] Design system (Button, Input, Card, Badge, Modal primitives)
- [ ] Dashboard layout (Navbar, Sidebar, responsive)
- [ ] PermitBrowser component (search, filter, pagination)
- [ ] PermitCard component (permit display, trade badges)
- [ ] Export to CSV feature
- [ ] Component tests (Vitest)
- [ ] E2E tests (Playwright)
- [ ] GitHub Actions CI: linting, type-checking, component tests, E2E
- [ ] Lighthouse >90, WAVE accessible (0 violations)
- [ ] README.md (setup + deployment)

### Testing & QA

- [ ] Pytest fixtures (real municipal PDFs)
- [ ] Ground-truth extraction (expected_outputs.json)
- [ ] 100% backend coverage (domain/engine)
- [ ] 80% frontend coverage (components/hooks)
- [ ] E2E: sign-up → alert → export
- [ ] Cost audit (token tracking, budget enforcement)
- [ ] Hallucination check (verbatim quotes in source)
- [ ] Deduplication test (same PDF not reprocessed)

### Documentation

- [ ] CLAUDE.md (backend system prompt)
- [ ] MODERN_DEV_BEST_PRACTICES.md (architecture + patterns)
- [ ] TESTING_STRATEGY.md (test organization)
- [ ] SKILL_BASED_MODULARIZATION.md (team structure)
- [ ] API documentation (OpenAPI, Zod schemas)
- [ ] Architecture decision records (ADRs)

---

## 🚀 Getting Started

### 1. Clone & Install

```bash
git clone https://github.com/aknath1996/municipal-intelligence.git
cd municipal-intelligence

# Backend
python -m venv venv
source venv/bin/activate  # or venv\Scripts\activate on Windows
pip install -r requirements.txt

# Frontend
cd frontend
npm install
```

### 2. Backend: Local Development

```bash
# Run pipeline on a city
python -m municipal_intel.cli run-city tx_coppell

# Extract from local PDF
python -m municipal_intel.cli extract-local tests/fixtures/sample.pdf --city tx_coppell

# Generate 7 AM digest
python -m municipal_intel.cli digest --city tx_coppell

# Run tests
pytest tests/ -v --cov=src/municipal_intel

# Run with SQLite (default)
export DATABASE_URL=sqlite:///./local.db
python -m municipal_intel.cli run-city tx_coppell
```

### 3. Frontend: Local Development

```bash
npm run dev
# → http://localhost:3000

# Run component tests
npm run test:unit

# Run E2E tests
npm run test:e2e

# Build for production
npm run build
npm run start
```

---

## 📞 Support & Questions

### Unclear on a Concept?

**Hexagonal Architecture:**
- Read: MODERN_DEV_BEST_PRACTICES.md § 1 (Architectural Philosophy)
- Example: `src/municipal_intel/domain/ports.py` (Protocol definitions)

**Testing Strategy:**
- Read: TESTING_STRATEGY.md (full guide)
- Example: `tests/domain/test_models.py` (Pydantic validation)

**Team Structure:**
- Read: SKILL_BASED_MODULARIZATION.md (roles & code ownership)
- Reference: Code ownership map

**AI Best Practices:**
- Read: MODERN_DEV_BEST_PRACTICES.md § 4 (LLM extraction, cost tracking)
- Example: `src/municipal_intel/adapters/extractors/llm_extractor.py` (prompt design)

---

## 🎓 Key Principles

1. **Hexagonal Architecture:** Business logic isolated (domain/), infrastructure swappable (adapters/)
2. **Type Safety:** Pydantic v2 (backend) + Zod (frontend) mirrors for runtime validation
3. **Anti-Hallucination:** Every extracted field has `source_url`, `source_page_numbers`, `verbatim_quote`
4. **Cost Control:** Two-stage extraction funnel (deterministic $0 triage + LLM $)
5. **Immutable Data:** SHA-256 artifact deduplication, frozen Pydantic models
6. **State Machine:** Documents flow through explicit states (FETCHED → TRIAGED → SCORED)
7. **Skill-Based Modularization:** Clear code ownership (ML/AI, Backend, Frontend, QA)
8. **Testing Pyramid:** 70% unit, 20% integration, 10% E2E
9. **Config-Driven:** No hardcoded URLs; all city/state rules in `configs/`
10. **Observable:** Structured JSON logging, cost tracking, performance monitoring

---

## 📊 Success Metrics (Phase 1)

| Metric | Target | Why |
|--------|--------|-----|
| **Backend Coverage** | ≥85% (Pytest) | Catch bugs before production |
| **Frontend Coverage** | ≥80% (Vitest + Playwright) | UI reliability |
| **Extraction Accuracy** | ≥92% (confidence_score) | Subscriber trust |
| **Hallucination Rate** | 0% (verbatim quote validation) | Data quality |
| **Cost per City** | ≤$50/month | Business viability |
| **Pipeline Latency** | ≤2s per document | UX responsiveness |
| **Test CI Time** | <10 min | Developer velocity |
| **Lighthouse Score** | ≥90 (all pages) | Frontend performance |
| **WCAG Accessibility** | 2.1 AA (0 violations) | Inclusive UX |

---

## 🔗 Key Files to Review

**Start Here:**
1. CLAUDE.md (backend constraints)
2. MODERN_DEV_BEST_PRACTICES.md (architecture overview)
3. SKILL_BASED_MODULARIZATION.md (understand your role)

**Deep Dives:**
4. TESTING_STRATEGY.md (test design)
5. UI_STRATEGY.md (frontend design)
6. UI_IMPLEMENTATION_PLAN.md (week-by-week roadmap)
7. PHASE_1_CHECKLIST.md (backend roadmap)

---

**You're ready to build a world-class B2B SaaS platform. 🚀**

**Last Check:** All team members have read their relevant sections?  
**Next Step:** Schedule kickoff meeting to align on Phase 1 priorities.
