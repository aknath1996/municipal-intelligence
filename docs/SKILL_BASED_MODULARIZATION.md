# Skill-Based Modularization — Team Structure & Code Ownership

**Goal:** Clear team responsibilities, minimized dependencies, fast parallel development  
**Org Model:** Backend (ML + Data) | Backend (Core API) | Frontend (UI/UX) | QA (Testing)

---

## 1. Team Roles & Code Ownership

### ML/AI Engineer
**Primary:** LLM extraction quality, cost optimization, hallucination mitigation

**Owns:**
- `src/municipal_intel/adapters/extractors/llm_extractor.py`
- `src/municipal_intel/engine/scorer.py`
- `src/municipal_intel/domain/models.py` (schema design)
- Prompt engineering + tuning
- Cost tracking (`engine/cost_tracker.py`)
- Tests: `tests/adapters/test_llm_extractor.py`, `tests/engine/test_scorer.py`

**Responsibilities:**
- Design Pydantic schemas for structured extraction (verbatim grounding)
- Implement prompt templates & few-shot examples
- Monitor extraction accuracy (confidence_score distribution)
- Optimize token usage (page triage, context windows)
- Alert if cost exceeds budget per trade vertical

**Interface (Contract):**
```python
# Input: Page text + metadata
# Output: list[ExtractedProject] with verbatim_quote + confidence_score
# Error Handling: LLMExtractionError with code, message, status_code
```

**Handoff to Core Backend:**
- Push changes to branch `feature/extraction/{feature-name}`
- Code review by Core Backend (must validate schema & error handling)
- Merge only after:
  - ✅ 100% test coverage (unit + mocking)
  - ✅ Offline fixture tests pass (no real API calls)
  - ✅ Cost tracking accurate (tokens logged)

---

### Backend Core Engineer
**Primary:** Data pipeline orchestration, storage, database, API contracts

**Owns:**
- `src/municipal_intel/engine/pipeline.py` (state machine)
- `src/municipal_intel/adapters/storage/` (ArtifactStore implementations)
- `src/municipal_intel/persistence/` (SQLAlchemy ORM, migrations)
- `src/municipal_intel/cli.py` (Typer commands)
- `src/municipal_intel/domain/ports.py` (Protocol definitions)
- Tests: `tests/engine/test_pipeline.py`, `tests/adapters/test_*_store.py`, E2E tests
- Database migrations, schema changes

**Responsibilities:**
- Coordinate fetch → store → triage → extract → score → notify flow
- Ensure idempotency (SHA-256 deduplication)
- Manage SQLite ↔ PostgreSQL abstraction
- Design API schema (matches Frontend validators)
- Monitor pipeline latency & throughput
- Document port interfaces (ArtifactStore, PortalConnector, etc.)

**Interface (Contract):**
```python
# Input: City config (tx_coppell.yaml) + raw artifacts
# Output: ExtractedProject stored in DB, ready for notification
# Error Handling: PipelineError with recovery strategy
```

**Handoff to ML Engineer:**
- Review `engine/scorer.py` for integration points
- Validate Pydantic schema changes
- Request: "Extract should return list[ExtractedProject], I'll orchestrate"

**Handoff to Frontend:**
- Publish API schema (OpenAPI/Zod validators)
- Document query endpoints: `GET /api/projects`, `GET /api/projects/{id}`, filters
- Example: "Frontend needs `jurisdiction`, `trade_triggers`, `confidence_score` to display"

---

### Frontend Engineer
**Primary:** React components, UX flows, real-time updates, accessibility

**Owns:**
- `src/app/` (Next.js pages, layouts)
- `src/components/` (React components)
- `src/lib/` (validators, hooks, API client)
- `tailwind.config.ts`, design system
- Tests: Component tests (Vitest), E2E tests (Playwright)
- Performance monitoring (Lighthouse, Core Web Vitals)

**Responsibilities:**
- Build dashboard: permit browser, filters, alerts, settings
- Implement sign-up → subscription → alert digest flow
- Validate API responses (Zod mirrors Pydantic)
- Optimize for no-scroll (single viewport design)
- Handle errors gracefully (AppError union types)
- Ensure WCAG 2.1 AA accessibility

**Interface (Contract):**
```typescript
// Input: API response (ExtractedProject JSON)
// Output: React component + UX state (filters, selections)
// Error Handling: AppError { code, message, statusCode }
```

**Handoff to Backend Core:**
- Request: "Need `GET /api/projects?jurisdiction=Coppell,TX&trade=MEDICAL_BUILD_OUT`"
- Provide Zod schema: `ExtractedProjectSchema` (mirrors backend Pydantic)
- Review: Backend verifies schema matches implementation

---

### QA Engineer
**Primary:** Test strategy, test automation, regression detection, cost validation

**Owns:**
- `tests/` (all test suites)
- `.github/workflows/test.yml` (CI/CD)
- Test fixtures, ground-truth data
- Performance benchmarks, regression tracking
- Cost audit (token usage, budget validation)

**Responsibilities:**
- Write fixtures (real municipal documents)
- Implement unit, integration, E2E tests
- Run nightly builds, monitor test flakiness
- Validate hallucination mitigation (verbatim quotes)
- Ensure deduplication works (SHA-256 accuracy)
- Audit LLM cost per city, alert if exceeds budget
- Performance testing (page load time, extraction latency)

**Interface (Contract):**
```
Input: Code from all teams
Output: Test report {coverage, pass_rate, flakiness, cost_audit}
Gate: PR blocked if coverage <80% or any test fails
```

---

## 2. Code Ownership Map

```
municipal-intelligence/
│
├── src/municipal_intel/
│   ├── domain/
│   │   ├── models.py              👤 ML/AI + Core Backend (review together)
│   │   ├── ports.py               👤 Core Backend
│   │   └── errors.py              👤 Core Backend + Frontend (error codes)
│   │
│   ├── engine/
│   │   ├── pipeline.py            👤 Core Backend
│   │   ├── scorer.py              👤 ML/AI
│   │   ├── cost_tracker.py        👤 ML/AI + QA (audit)
│   │   └── state.py               👤 Core Backend
│   │
│   ├── adapters/
│   │   ├── storage/
│   │   │   ├── local_disk.py      👤 Core Backend
│   │   │   └── s3_store.py        👤 Core Backend
│   │   ├── connectors/
│   │   │   ├── legistar.py        👤 Core Backend
│   │   │   └── web_agenda.py      👤 Core Backend
│   │   ├── extractors/
│   │   │   ├── page_triage.py     👤 ML/AI
│   │   │   └── llm_extractor.py   👤 ML/AI
│   │   ├── enrichers/
│   │   │   └── tx_cad_sos.py      👤 Core Backend + ML/AI
│   │   └── notifiers/
│   │       └── resend_email.py    👤 Core Backend
│   │
│   ├── persistence/
│   │   ├── db.py                  👤 Core Backend
│   │   └── tables.py              👤 Core Backend
│   │
│   └── cli.py                     👤 Core Backend
│
├── src/app/                       👤 Frontend
├── src/components/                👤 Frontend
├── src/lib/                       👤 Frontend
│
├── tests/                         👤 QA
├── configs/                       👤 Core Backend
│
└── .github/workflows/test.yml     👤 QA
```

---

## 3. Development Workflow & Code Review

### Branch Strategy

```
main (production-ready)
│
├── feature/extraction/verbatim-grounding      👤 ML/AI
├── feature/api/permit-endpoints               👤 Core Backend
├── feature/ui/permit-browser                  👤 Frontend
└── fix/deduplication-edge-case                👤 QA + Core Backend
```

### Code Review Workflow

**1. ML/AI Opens PR:** `feature/extraction/verbatim-grounding`
```
Changes:
  - src/municipal_intel/adapters/extractors/llm_extractor.py
  - src/municipal_intel/domain/models.py
  - tests/adapters/test_llm_extractor.py

Reviewers:
  ✅ Required: Core Backend (@backend-lead)
  ⭕ Optional: QA (@qa-lead) — cost impact

Merge Checklist:
  - ✅ Tests: 100% pass, >100% coverage (fixtures + mocking)
  - ✅ Cost: Tokens logged, budget enforced
  - ✅ Quality: verbatim_quote in source (hallucination check)
  - ✅ Schema: Pydantic v2 strict, frozen=True
  - ✅ Docs: Docstring explains prompt + extraction logic
```

**2. Core Backend Opens PR:** `feature/api/permit-endpoints`
```
Changes:
  - src/municipal_intel/engine/pipeline.py
  - src/municipal_intel/persistence/db.py
  - tests/engine/test_pipeline.py

Reviewers:
  ✅ Required: ML/AI (@ml-lead) — scorer integration
  ✅ Required: Frontend (@frontend-lead) — API schema
  ⭕ Optional: QA (@qa-lead) — integration test coverage

Merge Checklist:
  - ✅ Tests: Pipeline E2E passing
  - ✅ Schema: OpenAPI/Zod validators generated
  - ✅ Idempotency: SHA-256 deduplication verified
  - ✅ Docs: API endpoint examples
```

**3. Frontend Opens PR:** `feature/ui/permit-browser`
```
Changes:
  - src/app/(dashboard)/permits/page.tsx
  - src/components/permits/permit-browser.tsx
  - src/lib/hooks/usePermits.ts
  - tests/components/permit-card.test.tsx

Reviewers:
  ✅ Required: Core Backend (@backend-lead) — API contract
  ⭕ Optional: QA (@qa-lead) — E2E scenarios

Merge Checklist:
  - ✅ Tests: Component + E2E passing
  - ✅ Validation: Zod schemas match backend Pydantic
  - ✅ A11y: WCAG 2.1 AA, 0 axe violations
  - ✅ Performance: Lighthouse >90, CLS <0.1
  - ✅ Docs: Filter options, export formats
```

---

## 4. Handoff & Integration Points

### ML/AI → Core Backend Handoff

**When:** ML/AI finishes extraction logic  
**What:** `list[ExtractedProject]` with verbatim quotes + confidence scores

**Core Backend's Checklist:**
```python
# 1. Verify schema
assert project.verbatim_quote in source_text, "Hallucination detected"
assert 0.0 <= project.confidence_score <= 1.0, "Score bounds"

# 2. Integrate with pipeline
high_confidence = [p for p in projects if p.confidence_score >= 0.7]
await db.save_projects(high_confidence, source_hash)

# 3. Log & monitor
logger.info(f"Extracted {len(projects)} projects, {len(high_confidence)} high-conf")
cost_tracker.log(trade, cost_log)
```

### Core Backend → Frontend Handoff

**When:** Backend API ready  
**What:** OpenAPI schema + Zod validators + example responses

**Frontend's Checklist:**
```typescript
// 1. Generate/validate Zod schemas
const response = await apiClient<ExtractedProject[]>('/api/projects');
const validated = ExtractedProjectSchema.array().parse(response);

// 2. Build UI components
export function PermitCard({ permit }: { permit: ExtractedProject }) {
  return <div>{permit.project_title}</div>;
}

// 3. Verify error handling
catch (err) {
  if (err instanceof AppError && err.code === 'EXTRACTION_FAILED') {
    // Handle gracefully
  }
}
```

### Frontend → QA Handoff

**When:** Frontend feature complete  
**What:** E2E test scenarios + acceptance criteria

**QA's Checklist:**
```typescript
test('User filters permits by trade, exports to CSV', async ({ page }) => {
  // 1. Navigate to permits
  // 2. Filter by MEDICAL_BUILD_OUT
  // 3. Click export
  // 4. Verify CSV content
  expect(csv).toContain('MEDICAL_BUILD_OUT');
});
```

---

## 5. Communication Protocol

### Async: GitHub Issues & Discussions

```
Issue Template:
Title: [Backend] Need permit search API endpoint
Description:
- Frontend needs: GET /api/projects?jurisdiction=X&trade=Y
- Expected response: { projects: ExtractedProject[], total: int }
- Filters: jurisdiction, trade_triggers, min_acreage, min_valuation
- Pagination: limit=50, offset=0

Assigned to: @core-backend-lead
Labels: backend, api-contract, frontend-dependency
```

### Sync: Weekly Standup (15 min)

```
Each engineer: 1 min on current blocker + next task

ML/AI:
  "Extraction accuracy at 93%, finished verbatim grounding.
   Next: Tune prompts for commercial HVAC. No blockers."

Core Backend:
  "Integrated ML extraction into pipeline, 95% tests passing.
   Blocker: Need API schema agreement from Frontend. 
   Next: Implement permit search endpoint."

Frontend:
  "Waiting on API schema to build PermitBrowser. 
   Ready to start once I see endpoint examples."

QA:
  "Setup test fixtures, wrote unit test scaffolds.
   Need ML to confirm extraction accuracy targets.
   Next: E2E test suite for sign-up flow."
```

### Sync: Code Review Huddle (30 min, only when blocked)

```
Example: Core Backend's PR has conflicts with ML's scorer logic

Attendees: ML/AI, Core Backend, QA

Outcome: Agree on scorer interface, merge order, integration tests
```

---

## 6. Skill Development & Cross-Training

### Rotation (Optional)

```
Q1: ML/AI → spends 1 sprint on Core Backend (pipeline + DB)
Q2: Frontend → spends 1 sprint on API integration testing
Q3: Core Backend → spends 1 sprint on LLM cost optimization
Q4: QA → spends 1 sprint on extraction quality assurance
```

### Pairing Sessions (Weekly)

```
Monday 10 AM: ML/AI + Core Backend
  Topic: Cost tracking + budget enforcement design

Wednesday 2 PM: Frontend + Core Backend
  Topic: API schema design + error handling patterns

Friday 3 PM: QA + All
  Topic: Test strategy alignment + coverage targets
```

---

## 7. Monitoring & On-Call

### Alerts (Routing)

| Alert | Owner | Escalate |
|-------|-------|----------|
| Extraction accuracy drops below 85% | ML/AI | Core Backend |
| LLM API quota exceeded | ML/AI + QA | CEO |
| Database query slow (>2s) | Core Backend | DevOps |
| Frontend 500 error rate >1% | Frontend | Core Backend |
| Test flakiness >5% | QA | All |
| Budget exceeded for trade | ML/AI + QA | Core Backend |

### On-Call Rotation

```
Week 1: ML/AI (extraction issues)
Week 2: Core Backend (pipeline, API)
Week 3: Frontend (dashboard, sign-up)
Week 4: QA (test failures, quality)
```

---

## 8. Success Metrics

### ML/AI Engineer
- ✅ Extraction accuracy ≥92% (confidence_score)
- ✅ Cost per city ≤$50/month (token tracking)
- ✅ Hallucination rate = 0% (verbatim quote validation)

### Core Backend Engineer
- ✅ Pipeline latency ≤2s per document
- ✅ Deduplication 100% (SHA-256)
- ✅ API uptime ≥99.5%

### Frontend Engineer
- ✅ Lighthouse score ≥90 (all pages)
- ✅ Time to Interaction ≤3s
- ✅ WCAG 2.1 AA (0 axe violations)

### QA Engineer
- ✅ Test coverage ≥85% (backend), ≥80% (frontend)
- ✅ CI/CD time <10 min (PR to review)
- ✅ Flakiness <1% (consistent test runs)

---

**Ready to execute with this structure. 🚀**
