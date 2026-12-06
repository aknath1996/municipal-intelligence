# Architecture Deep Dive

> **Scope note (2026-12-05):** This document's SQLite-first examples and
> Legistar/PDF flow describe the original architecture plan. The active
> Phase 1 path is Dallas OpenData → address-based missing-permit detection
> → Neon Postgres. See [METRO_PIVOT.md](./METRO_PIVOT.md) for current
> architecture, database setup, and implementation status.

## Hexagonal Architecture (Ports & Adapters)

This project uses **Hexagonal Architecture** to decouple business logic from infrastructure concerns.

### Core Principle

```
┌─────────────────────────────────────────────────┐
│                 DOMAIN LAYER                     │
│  (models.py, ports.py)                          │
│  ✅ ZERO external framework imports             │
│  ✅ ZERO database imports                       │
│  ✅ ZERO HTTP client imports                    │
└─────────────────────────────────────────────────┘
         ▲                               ▲
         │                               │
         │ Ports (Protocol interfaces)   │
         │                               │
         │                               │
┌────────┴───────────┐          ┌────────┴───────────┐
│   ENGINE LAYER     │          │  ADAPTER LAYER     │
│ (pipeline.py,      │          │ (storage/, connec- │
│  scorer.py)        │          │  tors/, extractors/│
│                    │          │  enrichers/,       │
│ ✅ Orchestration   │          │  notifiers/)       │
│ ✅ Scoring logic   │          │                    │
│ ✅ Cost tracking   │          │ ✅ Implementations │
└────────┬───────────┘          └────────┬───────────┘
         │                               │
         └───────────┬───────────────────┘
                     │
         ┌───────────▼───────────┐
         │  PERSISTENCE LAYER    │
         │  (SQLite/PostgreSQL)  │
         └───────────────────────┘
```

### Why This Matters

**Problem:** Most SaaS projects couple business logic to frameworks:
```python
# BAD: Business logic mixed with infrastructure
from fastapi import FastAPI
from sqlalchemy import Column, String

class Project:
    name = Column(String)  # Can't use without database
    
    def score(self):
        # Can't test without FastAPI/DB running
        return self.acreage * 10
```

**Solution:** Pure business logic, infrastructure as plugins:
```python
# GOOD: Business logic pure, infrastructure swappable
class ExtractedProject(BaseModel):
    name: str
    acreage: Optional[float]
    
def score_project(project: ExtractedProject) -> float:
    # Can test without any infrastructure
    return project.acreage * 10 if project.acreage else 0

# Swap implementations by changing this one line:
artifact_store = LocalDiskStore()  # or R2ObjectStore()
```

---

## Layer Responsibilities

### 1. Domain Layer (`src/municipal_intel/domain/`)

**Responsibility:** Pure business logic, data validation

**Files:**
- `models.py` — Pydantic v2 schemas (RawArtifact, ExtractedProject, etc.)
- `ports.py` — Protocol interfaces (ArtifactStore, PortalConnector, etc.)
- `errors.py` — Custom exceptions

**Rules:**
- ✅ Pydantic BaseModel
- ✅ Python built-ins (list, dict, str, int, float, datetime)
- ❌ No `import sqlalchemy`
- ❌ No `import httpx`
- ❌ No `import anthropic`
- ❌ No framework imports (FastAPI, Django, etc.)

**Example:**
```python
# domain/models.py
class ExtractedProject(BaseModel):
    case_or_permit_id: str
    verbatim_quote: str  # Anti-hallucination
    source_url: str
    source_page_numbers: list[int]
    confidence_score: float
```

### 2. Engine Layer (`src/municipal_intel/engine/`)

**Responsibility:** Orchestration, scoring, cost tracking

**Files:**
- `pipeline.py` — State machine (FETCHED → TRIAGED → EXTRACTED → etc.)
- `base_scorer.py` — Deterministic scoring (global relevance)
- `subscriber_scorer.py` — Personalized scoring (per subscriber)
- `cost_tracker.py` — LLM spend tracking + budget enforcement

**Rules:**
- ✅ Depends on domain/ (models, ports)
- ✅ Calls adapter implementations (via protocol interfaces)
- ❌ No direct database imports
- ❌ No hardcoded configuration

**Example:**
```python
# engine/pipeline.py
class Pipeline:
    def __init__(self, store: ArtifactStore, extractor: DocumentExtractor):
        self.store = store
        self.extractor = extractor
    
    async def process(self, artifact: RawArtifact) -> ExtractedProject:
        # State machine: FETCHED → TRIAGED → EXTRACTED
        artifact.state = "TRIAGED"
        pages = await self.extractor.triage_pages(artifact)
        
        artifact.state = "EXTRACTED"
        project = await self.extractor.extract_project(artifact, pages)
        return project
```

### 3. Adapter Layer (`src/municipal_intel/adapters/`)

**Responsibility:** Concrete implementations of ports

**Sub-directories:**
- `storage/` — ArtifactStore implementations (LocalDiskStore, R2ObjectStore)
- `connectors/` — PortalConnector implementations (LegistarConnector, WebAgendaConnector)
- `extractors/` — DocumentExtractor implementations (PageTriageFilter, LLMExtractor)
- `enrichers/` — EntityEnricher implementations (TxCadSosEnricher, NullEnricher)
- `notifiers/` — AlertNotifier implementations (HtmlFileNotifier, ResendEmailNotifier)

**Rules:**
- ✅ Depends on domain/
- ✅ Depends on engine/
- ✅ Imports external libraries (httpx, anthropic, pymupdf, etc.)
- ✅ Implements Protocol interfaces from ports.py
- ❌ No business logic (that belongs in engine/)

**Example:**
```python
# adapters/storage/local_disk.py
class LocalDiskStore:
    def store(self, artifact: RawArtifact, content: bytes) -> str:
        hash_id = hashlib.sha256(content).hexdigest()
        path = f"data/raw/{artifact.jurisdiction}/{hash_id}"
        with open(path, "wb") as f:
            f.write(content)
        return hash_id
    
    def fetch(self, artifact_id: str) -> Optional[bytes]:
        path = f"data/raw/.../{artifact_id}"
        with open(path, "rb") as f:
            return f.read()
```

### 4. Persistence Layer (`src/municipal_intel/persistence/`)

**Responsibility:** Data access via ORM

**Files:**
- `db.py` — SQLAlchemy engine setup (SQLite ↔ PostgreSQL via env var)
- `tables.py` — ORM models (declarative base)
- `repository.py` — Data access layer (save, fetch, query)

**Rules:**
- ✅ SQLAlchemy 2.0 async/sync
- ✅ Depends on domain/ (models)
- ✅ Swappable via DATABASE_URL env var

**Example:**
```python
# persistence/db.py
DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///municipal_intel.db")
engine = create_engine(DATABASE_URL)

# persistence/tables.py
class ProjectTable(Base):
    __tablename__ = "extracted_projects"
    id: int = Column(Integer, primary_key=True)
    case_id: str = Column(String, unique=True)
    # Fields match domain/models.py ExtractedProject
```

---

## Data Flow (How It All Works Together)

```
1. PortalConnector (Adapter)
   ↓ Fetches documents from municipal portal
   
2. ArtifactStore (Adapter)
   ↓ Hashes + stores raw PDF (immutable)
   
3. Pipeline (Engine)
   ↓ Coordinates: triage → extract → score
   
4. DocumentExtractor (Adapter)
   a. PageTriageFilter (Deterministic, $0)
      ↓ PyMuPDF keyword scoring
   b. LLMExtractor (Selective, Claude/Gemini)
      ↓ Structured extraction + Pydantic validation
   
5. ExtractedProject (Domain)
   ↓ Pydantic v2 validated, verbatim grounded
   
6. EntityEnricher (Adapter, Phase 2)
   ↓ CAD + SOS lookup
   
7. Scorer (Engine)
   ↓ Trade-vertical + subscriber-specific scoring
   
8. AlertNotifier (Adapter)
   ↓ 7:00 AM HTML/email digest
   
9. Repository (Persistence)
   ↓ Saves everything to SQLite/PostgreSQL
```

---

## Phase Transitions (How Adapters Swap)

### Phase 1 → Phase 2 (Add Entity Enrichment)

**Phase 1:**
```python
# No enrichment
pipeline = Pipeline(
    store=LocalDiskStore(),
    extractor=LLMExtractor(),
    enricher=NullEnricher(),  # Does nothing
)
```

**Phase 2:**
```python
# Add entity enrichment (1 line change)
pipeline = Pipeline(
    store=LocalDiskStore(),
    extractor=LLMExtractor(),
    enricher=TxCadSosEnricher(cad_api_key=os.getenv("CAD_API_KEY")),
)
```

**Business logic in `engine/pipeline.py` doesn't change.** The enricher protocol is designed to be optional.

---

### Phase 2 → Phase 3 (Upgrade Infrastructure)

**Phase 2:**
```python
# Local storage, SQLite
DATABASE_URL = "sqlite:///municipal_intel.db"
artifact_store = LocalDiskStore()
notifier = HtmlFileNotifier()
```

**Phase 3:**
```python
# Cloud storage, PostgreSQL, production email
DATABASE_URL = "postgresql://prod-db.rds.amazonaws.com/..."
artifact_store = R2ObjectStore(r2_bucket="municipal-intel", r2_key=os.getenv("R2_KEY"))
notifier = ResendEmailNotifier(resend_key=os.getenv("RESEND_API_KEY"))
```

**Zero changes to business logic.** Only 1-line config changes in `__main__`.

---

## Anti-Patterns We Avoid

### ❌ Pattern 1: Framework-Coupled Business Logic
```python
# BAD: Can't test without FastAPI running
from fastapi import FastAPI
app = FastAPI()

@app.post("/extract")
async def extract_endpoint(pdf: UploadFile) -> dict:
    # Business logic mixed with HTTP handling
    return extract_project(pdf.file)  # Can't test this
```

**Solution:** Separate concerns
```python
# GOOD: Business logic testable independently
def extract_project(content: bytes) -> ExtractedProject:
    # Pure logic, no FastAPI
    pass

# CLI adapter
@click.command()
def run_city(city: str):
    content = fetch_from_portal(city)
    project = extract_project(content)
    print(project)
```

### ❌ Pattern 2: Hardcoded Configuration
```python
# BAD: Can't scale to multiple cities
class Extractor:
    COPPELL_PORTAL = "https://coppelltexas.legistar.com"
    CARROLLTON_PORTAL = "https://carrolltontexas.legistar.com"
    
    def fetch(self, city: str):
        if city == "tx_coppell":
            return fetch_from(self.COPPELL_PORTAL)
```

**Solution:** Config-driven
```python
# GOOD: 50 cities with no code change
# configs/cities/tx_coppell.yaml
city: Coppell
portal_type: legistar
portal_config:
  base_url: https://coppelltexas.legistar.com
```

### ❌ Pattern 3: Hallucination-Prone Extraction
```python
# BAD: No grounding, fields can be guessed
class Project:
    acreage: float  # What if document says "approx 5 acres"?
    # We'll guess 5.0, hallucinate 10.0?
```

**Solution:** Verbatim grounding
```python
# GOOD: Every field must cite source
class ExtractedProject(BaseModel):
    acreage: Optional[float] = None  # None if not explicitly stated
    verbatim_quote: str  # Prove it came from text
    source_page_numbers: list[int]
```

---

## Testing Strategy

### Unit Tests (No Infrastructure)
```python
# tests/test_domain_models.py
def test_extracted_project_validation():
    # Pure Pydantic, no database
    project = ExtractedProject(
        case_or_permit_id="PD-123",
        verbatim_quote="...",
        # ...
    )
    assert project.confidence_score >= 0.0
```

### Integration Tests (With Real Claude)
```python
# tests/test_llm_extraction.py
def test_extraction_grounding():
    # Uses real Claude on fixture PDFs
    # Validates that verbatim_quote is actually in source text
    project = extractor.extract_project(fixture_artifact)
    assert fixture_text.find(project.verbatim_quote) >= 0
```

### End-to-End Tests (Full Pipeline)
```python
# tests/test_pipeline.py
async def test_pipeline_full_flow():
    # Fetches sample PDF, runs through entire pipeline
    # Validates: state transitions, database saves, digest generation
    pipeline = Pipeline(LocalDiskStore(), LLMExtractor())
    result = await pipeline.process(sample_coppell_permit)
    assert result.state == "SCORED"
    assert result.confidence_score > 0.7
```

---

## Cost Optimization

### Stage A: Deterministic Triage ($0)
```python
# adapters/extractors/page_triage.py
def triage_pages(artifact: RawArtifact, content: bytes) -> list[int]:
    keywords = ["commercial", "PD-", "SUP", "rezoning", "sq ft"]
    high_signal_pages = []
    
    for page_num, text in extract_pages(content):
        if any(kw in text for kw in keywords):
            high_signal_pages.append(page_num)
    
    return high_signal_pages  # Discard 90% of pages
```

**Cost:** Deterministic, local, $0

### Stage B: Selective LLM Extraction ($0.08–0.12 per project)
```python
# adapters/extractors/llm_extractor.py
def extract_project(artifact: RawArtifact, high_signal_pages: list[int]) -> Optional[ExtractedProject]:
    # Only send high-signal pages to Claude (12 pages instead of 150)
    # Cost: 12 pages × 3K tokens × $3/1M = $0.11
    return await claude.extract_structured(high_signal_pages)
```

**Cost:** Selective LLM, $0.08–0.12 per project

**Monthly (50 PDFs/day):**
- Stage A: $0 × 1,500 = $0
- Stage B: $0.10 × 1,500 = $150
- **Total: $150/month LLM cost**

---

## Configuration Hierarchy

### Project Level
```python
# .env
ANTHROPIC_API_KEY=sk-ant-...
DATABASE_URL=sqlite:///municipal_intel.db
```

### State Level
```yaml
# configs/states/tx.yaml
state: TX
enrichment:
  cad_lookup:
    enabled: true
    api_url: https://...
```

### City Level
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

## Determinism (Same Input = Same Output)

**Why it matters:** You need to validate that extraction quality doesn't degrade over time.

```python
# Given same PDF + same triage rules + same LLM model
# You should get identical output every time

def test_deterministic_extraction():
    artifact = sample_permit_pdf
    
    result1 = extractor.triage_pages(artifact)
    result2 = extractor.triage_pages(artifact)
    
    assert result1 == result2  # Same pages selected
    
    project1 = extractor.extract_project(artifact, result1)
    project2 = extractor.extract_project(artifact, result2)
    
    # Same seed to Claude = same output
    assert project1.case_or_permit_id == project2.case_or_permit_id
```

**Implementation:** Use `temperature=0` for Claude (deterministic), log random seeds for reproducibility.

---

## Next: Implementation

1. **Week 1:** Implement `engine/pipeline.py` (state machine)
2. **Week 2:** Implement `adapters/storage/local_disk.py` (artifact storage)
3. **Week 3:** Implement `adapters/extractors/page_triage.py` (Stage A)
4. **Week 4:** Implement `adapters/extractors/llm_extractor.py` (Stage B)
5. **Week 5–8:** CLI, configuration, testing, validation

---

## Key Takeaway

**Hexagonal architecture lets you:**
- ✅ Test business logic without infrastructure (fast, cheap, reliable)
- ✅ Swap implementations (SQLite ↔ Postgres, LocalDisk ↔ R2, Claude ↔ Gemini)
- ✅ Scale to 50+ cities with zero code changes (config-driven)
- ✅ Prove extraction quality via deterministic tests
- ✅ Optimize costs by swapping expensive components

**Result:** When Phase 1 MVP proves viable, Phase 2 / Phase 3 upgrades take days, not weeks.
