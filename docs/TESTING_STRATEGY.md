# Testing Strategy — Municipal Intelligence

**Scope:** Backend AI pipeline + Frontend UI/UX + End-to-End flows  
**Testing Pyramid:** 70% Unit | 20% Integration | 10% E2E  
**CI/CD:** GitHub Actions (pre-commit, PR, merge)

---

## 1. Backend Testing (Python + Pytest)

### Unit Tests: Domain Logic (70%)

**File Structure:**
```
tests/
├── domain/
│   ├── test_models.py           # Pydantic schema validation
│   └── test_errors.py           # Custom exception handling
├── engine/
│   ├── test_pipeline.py         # State machine transitions
│   ├── test_scorer.py           # Relevance scoring logic
│   └── test_cost_tracker.py     # Budget enforcement
├── adapters/
│   ├── test_page_triage.py      # Deterministic PDF filtering ($0)
│   ├── test_llm_extractor.py    # LLM extraction with mocking
│   └── test_local_disk_store.py # Artifact deduplication (SHA-256)
└── fixtures/
    ├── sample_permit.pdf        # Real municipal permit PDF
    └── expected_output.json      # Ground-truth extraction
```

**Example: test_models.py**
```python
# tests/domain/test_models.py
import pytest
from municipal_intel.domain.models import ExtractedProject

def test_extracted_project_validates_stage():
    """Pydantic validation: stage must be in allowed literals."""
    with pytest.raises(ValueError, match="Invalid stage"):
        ExtractedProject(
            case_or_permit_id="PD-001",
            jurisdiction="Coppell, TX",
            stage="INVALID_STAGE",  # Should raise
            project_title="Test",
            site_address_or_intersection="Main St",
            trade_triggers=[],
            verbatim_quote="test",
            source_url="http://example.com",
            source_page_numbers=[1],
            confidence_score=0.9
        )

def test_extracted_project_confidence_bounds():
    """Confidence score must be 0.0-1.0."""
    with pytest.raises(ValueError, match="confidence_score"):
        ExtractedProject(
            case_or_permit_id="PD-001",
            jurisdiction="Coppell, TX",
            stage="PRE_PERMIT_ZONING",
            project_title="Test",
            site_address_or_intersection="Main St",
            trade_triggers=[],
            verbatim_quote="test",
            source_url="http://example.com",
            source_page_numbers=[1],
            confidence_score=1.5  # Out of bounds
        )

def test_extracted_project_immutable():
    """Frozen=True: cannot modify after creation."""
    project = ExtractedProject(
        case_or_permit_id="PD-001",
        jurisdiction="Coppell, TX",
        stage="PRE_PERMIT_ZONING",
        project_title="Test",
        site_address_or_intersection="Main St",
        trade_triggers=[],
        verbatim_quote="test",
        source_url="http://example.com",
        source_page_numbers=[1],
        confidence_score=0.9
    )
    
    with pytest.raises(Exception):  # FrozenInstanceError
        project.project_title = "Modified"
```

### Integration Tests: Adapters + Domain (20%)

**Example: test_llm_extractor.py**
```python
# tests/adapters/test_llm_extractor.py
import pytest
from unittest.mock import patch, MagicMock
from municipal_intel.adapters.extractors.llm_extractor import LLMExtractor
from municipal_intel.domain.models import ExtractedProject

@pytest.fixture
def sample_permit_text():
    """Real permit document text."""
    return """
    CASE NO: PD-214R11-C
    APPLICANT: Acme Medical Group
    LOCATION: 1500 Main Street, Coppell, TX
    ACREAGE: 5.0 acres
    BUILDING SQ FT: 25,000
    VALUATION: $2,300,000
    DESCRIPTION: Medical clinic with parking
    """

@pytest.mark.asyncio
async def test_extraction_requires_verbatim_quote(sample_permit_text):
    """Anti-hallucination: every field must cite source."""
    extractor = LLMExtractor()
    
    # Mock Claude API response
    mock_response = MagicMock()
    mock_response.content[0].text = '''[{
        "case_or_permit_id": "PD-214R11-C",
        "jurisdiction": "Coppell, TX",
        "stage": "PRE_PERMIT_ZONING",
        "project_title": "Medical Clinic",
        "site_address_or_intersection": "1500 Main Street",
        "acreage": 5.0,
        "building_sqft": 25000,
        "estimated_valuation_usd": 2300000,
        "verbatim_quote": "ACREAGE: 5.0 acres",
        "trade_triggers": ["MEDICAL_BUILD_OUT"],
        "source_url": "http://coppell.gov/permits/PD-214R11-C",
        "source_page_numbers": [1, 2],
        "confidence_score": 0.95
    }]'''
    mock_response.usage.input_tokens = 1500
    mock_response.usage.output_tokens = 500
    
    with patch.object(extractor.client, 'messages', return_value=mock_response):
        projects = await extractor.extract(sample_permit_text, [1, 2])
    
    assert len(projects) == 1
    assert projects[0].verbatim_quote == "ACREAGE: 5.0 acres"
    assert projects[0].verbatim_quote in sample_permit_text, "Quote must be from source"

@pytest.mark.asyncio
async def test_extraction_null_for_missing_fields(sample_permit_text_no_acreage):
    """If acreage not in text, return None (not guessed)."""
    extractor = LLMExtractor()
    
    mock_response = MagicMock()
    mock_response.content[0].text = '''[{
        "case_or_permit_id": "PD-001",
        "acreage": null,
        "verbatim_quote": "LOCATION: Main St"
    }]'''
    
    with patch.object(extractor.client, 'messages', return_value=mock_response):
        projects = await extractor.extract(sample_permit_text_no_acreage, [1])
    
    assert projects[0].acreage is None, "Should not infer missing field"
```

### End-to-End Tests: Full Pipeline (10%)

**Example: test_pipeline.py**
```python
# tests/test_pipeline.py
import pytest
from pathlib import Path
from municipal_intel.engine.pipeline import MunicipalPipeline

@pytest.fixture
def pipeline():
    """Full pipeline with SQLite + local disk."""
    return MunicipalPipeline(
        storage="local_disk",
        db_url="sqlite:///:memory:",
        llm_model="claude-3-haiku"  # Cheap for testing
    )

@pytest.mark.asyncio
async def test_full_pipeline_fetches_stores_extracts_scores(pipeline):
    """E2E: Fetch → Store → Triage → Extract → Score → Notify."""
    
    pdf_path = Path("tests/fixtures/coppell_permit_packet.pdf")
    
    # 1. Fetch (mocked)
    with patch('httpx.get') as mock_get:
        mock_get.return_value.content = pdf_path.read_bytes()
        
        # 2. Run pipeline
        result = await pipeline.run_city("tx_coppell")
    
    # 3. Verify stored in DB
    projects = await pipeline.db.get_projects_for_city("tx_coppell")
    assert len(projects) > 0, "Should extract at least one project"
    
    # 4. Verify SHA-256 deduplication
    result2 = await pipeline.run_city("tx_coppell")
    assert len(result2) == 0, "Should skip duplicate (same hash)"
    
    # 5. Verify scoring
    high_score_projects = [p for p in projects if p.confidence_score >= 0.7]
    assert len(high_score_projects) > 0, "Should score relevant projects >=0.7"

@pytest.mark.asyncio
async def test_cost_budget_stops_extraction(pipeline):
    """Budget enforcement: stop if trade spent > limit."""
    
    # Set low budget
    pipeline.cost_tracker.budget["MEDICAL_BUILD_OUT"] = 1.0  # $1
    
    # 100 medical projects would cost > $1, should stop at some point
    skipped_count = 0
    async for project in pipeline.stream_projects_for_city("tx_coppell"):
        if project.trade_triggers[0] == "MEDICAL_BUILD_OUT":
            if not pipeline.cost_tracker.can_extract(project.trade_triggers[0]):
                skipped_count += 1
    
    assert skipped_count > 0, "Should skip extraction when budget exceeded"
```

---

## 2. Frontend Testing (React + Playwright + Vitest)

### Unit Tests: Components (70%)

**File Structure:**
```
tests/
├── components/
│   ├── permit-card.test.tsx       # Component rendering
│   ├── permit-filters.test.tsx    # Filter logic
│   └── alert-digest.test.tsx      # Email digest layout
├── lib/
│   ├── api-client.test.ts         # Error handling
│   ├── validators.test.ts         # Zod schema validation
│   └── hooks/usePermits.test.ts   # React Query caching
└── e2e/
    ├── permit-browser.spec.ts     # Critical user flows
    └── auth.spec.ts               # Sign-up → Alert
```

**Example: permit-card.test.tsx**
```typescript
// tests/components/permit-card.test.tsx
import { render, screen } from '@testing-library/react';
import { PermitCard } from '@/components/permits/permit-card';
import { ExtractedProject } from '@/lib/validators';

const mockPermit: ExtractedProject = {
  case_or_permit_id: "PD-214R11-C",
  jurisdiction: "Coppell, TX",
  stage: "PRE_PERMIT_ZONING",
  project_title: "Medical Clinic",
  site_address_or_intersection: "1500 Main St",
  parcel_id: "12-345-678",
  acreage: 5.0,
  building_sqft: 25000,
  estimated_valuation_usd: 2300000,
  applicant_or_consultant: "Acme Developers",
  trade_triggers: ["MEDICAL_BUILD_OUT", "COMMERCIAL_HVAC"],
  hidden_constraints_and_notes: "Retail and medical only; no restaurants",
  verbatim_quote: "Medical clinic with 25,000 sq ft",
  source_url: "http://coppell.gov/permits/PD-214R11-C",
  source_page_numbers: [1, 2],
  confidence_score: 0.95
};

describe('PermitCard', () => {
  it('renders permit title and address', () => {
    render(<PermitCard permit={mockPermit} />);
    expect(screen.getByText('Medical Clinic')).toBeInTheDocument();
    expect(screen.getByText('1500 Main St')).toBeInTheDocument();
  });

  it('displays trade trigger badges', () => {
    render(<PermitCard permit={mockPermit} />);
    expect(screen.getByText('MEDICAL_BUILD_OUT')).toBeInTheDocument();
    expect(screen.getByText('COMMERCIAL_HVAC')).toBeInTheDocument();
  });

  it('shows valuation formatted with commas', () => {
    render(<PermitCard permit={mockPermit} />);
    expect(screen.getByText('$2,300,000')).toBeInTheDocument();
  });

  it('renders source citation link', () => {
    render(<PermitCard permit={mockPermit} />);
    const link = screen.getByRole('link', { name: /view source/i });
    expect(link).toHaveAttribute('href', mockPermit.source_url);
  });

  it('shows confidence score as percentage', () => {
    render(<PermitCard permit={mockPermit} />);
    expect(screen.getByText('95% confidence')).toBeInTheDocument();
  });
});
```

### Integration Tests: Hooks + API (20%)

**Example: usePermits.test.ts**
```typescript
// tests/lib/hooks/usePermits.test.ts
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { usePermits } from '@/lib/hooks/usePermits';
import * as apiClient from '@/lib/api-client';

jest.mock('@/lib/api-client');

describe('usePermits', () => {
  it('fetches permits on mount', async () => {
    const mockPermits = [
      { case_or_permit_id: "PD-001", jurisdiction: "Coppell, TX", /* ... */ }
    ];
    
    jest.spyOn(apiClient, 'fetchPermits').mockResolvedValue(mockPermits);
    
    const wrapper = ({ children }: any) => (
      <QueryClientProvider client={new QueryClient()}>
        {children}
      </QueryClientProvider>
    );
    
    const { result } = renderHook(() => usePermits(), { wrapper });
    
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    
    expect(result.current.permits).toEqual(mockPermits);
    expect(apiClient.fetchPermits).toHaveBeenCalledOnce();
  });

  it('caches permits for 5 minutes (staleTime)', async () => {
    jest.spyOn(apiClient, 'fetchPermits').mockResolvedValue([]);
    
    const queryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: 1000 * 60 * 5 } }
    });
    
    const wrapper = ({ children }: any) => (
      <QueryClientProvider client={queryClient}>
        {children}
      </QueryClientProvider>
    );
    
    const { result, rerender } = renderHook(() => usePermits(), { wrapper });
    
    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });
    
    // Rerender (should not refetch)
    rerender();
    
    expect(apiClient.fetchPermits).toHaveBeenCalledTimes(1);
  });
});
```

### End-to-End Tests: User Flows (10%)

**Example: permit-browser.spec.ts**
```typescript
// e2e/permit-browser.spec.ts
import { test, expect } from '@playwright/test';

test.describe('Permit Browser', () => {
  test.beforeEach(async ({ page }) => {
    // Sign in with test account
    await page.goto('/');
    await page.click('[data-testid="sign-in"]');
    await page.fill('[name="email"]', 'test@example.com');
    await page.fill('[name="password"]', 'password123');
    await page.click('button:has-text("Sign In")');
    
    // Navigate to permits
    await page.goto('/dashboard/permits');
    await page.waitForLoadState('networkidle');
  });

  test('should filter permits by trade trigger', async ({ page }) => {
    // Open trade filter dropdown
    await page.click('[data-testid="filter-trade-trigger"]');
    
    // Select MEDICAL_BUILD_OUT
    await page.click('[data-testid="option-MEDICAL_BUILD_OUT"]');
    
    // Verify filtered results
    const permits = await page.locator('[data-testid="permit-card"]').all();
    
    for (const permit of permits) {
      const badges = await permit.locator('[data-testid="trade-badge"]').allTextContents();
      expect(badges.join()).toContain('MEDICAL_BUILD_OUT');
    }
  });

  test('should export permits to CSV', async ({ page, context }) => {
    // Trigger download
    const downloadPromise = context.waitForEvent('download');
    await page.click('[data-testid="export-csv"]');
    
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/permits_\d{4}-\d{2}-\d{2}\.csv/);
    
    // Verify CSV content
    const path = await download.path();
    const fs = require('fs');
    const content = fs.readFileSync(path, 'utf-8');
    expect(content).toContain('case_or_permit_id');
    expect(content).toContain('PD-');
  });

  test('should update URL when filters change', async ({ page }) => {
    await page.click('[data-testid="filter-jurisdiction"]');
    await page.click('[data-testid="option-Coppell, TX"]');
    
    const url = page.url();
    expect(url).toContain('jurisdiction=Coppell%2C+TX');
  });

  test('should show loading state while fetching', async ({ page }) => {
    // Slow network
    await page.route('**/api/permits**', async route => {
      await new Promise(r => setTimeout(r, 2000));
      await route.continue();
    });
    
    await page.reload();
    
    // Loading spinner visible
    await expect(page.locator('[data-testid="loading-spinner"]')).toBeVisible();
    
    // Eventually loads
    await expect(page.locator('[data-testid="permit-card"]').first()).toBeVisible();
  });
});
```

---

## 3. CI/CD Testing Matrix

### GitHub Actions Workflow

**`.github/workflows/test.yml`**
```yaml
name: Test Suite
on: [push, pull_request]

jobs:
  backend-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v4
        with:
          python-version: '3.12'
      
      - name: Install dependencies
        run: |
          pip install -r requirements.txt
          pip install pytest pytest-asyncio pytest-cov
      
      - name: Run backend tests
        run: |
          pytest tests/ \
            --cov=src/municipal_intel \
            --cov-report=xml \
            --cov-report=term-missing \
            -v
      
      - name: Upload coverage
        uses: codecov/codecov-action@v3
        with:
          files: ./coverage.xml
          flags: backend
          name: backend-coverage

  frontend-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      
      - name: Install dependencies
        run: npm ci
      
      - name: Run component tests
        run: npm run test:unit -- --coverage
      
      - name: Run E2E tests
        run: npm run test:e2e
      
      - name: Upload coverage
        uses: codecov/codecov-action@v3
        with:
          flags: frontend
          name: frontend-coverage

  lint-typecheck:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v4
        with:
          python-version: '3.12'
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
      
      - name: Lint backend (ruff)
        run: pip install ruff && ruff check src/
      
      - name: Type check backend (mypy)
        run: pip install mypy && mypy src/
      
      - name: Lint frontend (eslint)
        run: npm ci && npm run lint
      
      - name: Type check frontend (tsc)
        run: npx tsc --noEmit
```

---

## 4. Test Data Strategy

### Fixtures: Real Municipal Documents

```
tests/fixtures/
├── coppell_permit_packet.pdf       # Real Coppell city packet (redacted)
├── carrollton_council_agenda.html  # Real Carrollton HTML agenda
└── expected_outputs/
    ├── coppell_permits_expected.json  # Ground-truth extraction
    └── carrollton_expected.json
```

**Why Real Docs:** 
- Tests run against **actual PDFs/HTML** (not mocked)
- Catches parser regressions (PyMuPDF updates, HTML structure changes)
- Verifies extraction accuracy with known ground-truth

### Test Data Versioning

```python
# tests/conftest.py
@pytest.fixture
def sample_permit_pdf():
    """
    Real Coppell permit packet, 15 pages, 2.3MB.
    Ground truth: 7 commercial projects extracted.
    Hash: sha256_abc123...
    Updated: 2026-12-01
    """
    path = Path(__file__).parent / "fixtures/coppell_permit_packet.pdf"
    return path.read_bytes()

@pytest.fixture
def expected_extraction(sample_permit_pdf):
    """
    Known extraction output from reliable model run.
    Used to detect regressions.
    """
    return [
        {
            "case_or_permit_id": "PD-214R11-C",
            "jurisdiction": "Coppell, TX",
            # ... full object
        }
        # ... 6 more projects
    ]
```

---

## 5. Test Coverage Targets

| Module | Target | Why |
|--------|--------|-----|
| `domain/models.py` | 100% | Schema validation is critical |
| `domain/ports.py` | 100% | Protocol contracts must be explicit |
| `engine/pipeline.py` | 95%+ | State machine must be bulletproof |
| `engine/scorer.py` | 90%+ | Relevance scoring affects UX |
| `adapters/extractors/` | 85%+ | LLM mocking limits coverage |
| `adapters/storage/` | 95%+ | Deduplication & versioning critical |
| `components/` (frontend) | 80%+ | UI components harder to test |
| `lib/hooks/` (frontend) | 90%+ | Data layer must be reliable |

**Coverage Report:**
```bash
# Backend
pytest --cov=src/municipal_intel --cov-report=html
# → Open htmlcov/index.html

# Frontend
npm run test:unit -- --coverage
# → Open coverage/index.html
```

---

## 6. Test Checklist Before Deployment

- [ ] Backend unit tests: **100% pass** (`pytest tests/`)
- [ ] Frontend unit tests: **100% pass** (`npm run test:unit`)
- [ ] E2E tests: **100% pass** (`npm run test:e2e`)
- [ ] Type checking: **0 errors** (`mypy src/` + `tsc --noEmit`)
- [ ] Linting: **0 errors** (`ruff check src/` + `eslint .`)
- [ ] Code coverage: **Backend ≥85%**, **Frontend ≥80%**
- [ ] Cost tracking: **Mock LLM calls logged** (no real API calls in tests)
- [ ] Deduplication: **SHA-256 hash verified** (same PDF not reprocessed)
- [ ] Hallucination check: **All quotes cited in source** (verbatim_quote in text)

---

**Ready to implement. 🧪**
