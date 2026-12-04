# Municipal Intelligence Engine

**AI-powered B2B municipal permit intelligence platform.** Ingests unstructured local government records (Planning & Zoning packets, City Council agendas, commercial permits), extracts structured commercial development intelligence, and pushes filtered 7:00 AM alerts to B2B subscribers.

**Domain:** minlane.com  
**GitHub:** aknath1996/municipal-intelligence  
**Architecture:** Hexagonal (Ports & Adapters)  
**Status:** Phase 1 (Local MVP)

---

## 📋 Quick Start

### Prerequisites

- Python 3.12+
- Git
- Anthropic API key (for Claude 3.5 Sonnet)
- Google API key (for Gemini 2.0 Flash)

### Installation

```bash
git clone https://github.com/aknath1996/municipal-intelligence.git
cd municipal-intelligence
python -m venv venv
source venv/bin/activate  # or `venv\Scripts\activate` on Windows
pip install -e ".[dev]"
```

### Configuration

Copy `.env.example` to `.env` and fill in your API keys:

```bash
cp .env.example .env
```

```env
ANTHROPIC_API_KEY=sk-ant-...
GOOGLE_API_KEY=...
DATABASE_URL=sqlite:///municipal_intel.db
LOG_LEVEL=INFO
```

### CLI Commands (Phase 1)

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
- Models: `RawArtifact`, `ExtractedProject`, `SubscriberFilter`, etc.
- Protocols: `ArtifactStore`, `PortalConnector`, `DocumentExtractor`, etc.

**Engine** (`src/municipal_intel/engine/`)
- Orchestration: `pipeline.py`
- Scoring: `base_scorer.py`, `subscriber_scorer.py`
- Cost tracking: `cost_tracker.py`

**Adapters** (`src/municipal_intel/adapters/`)
- **Storage:** `local_disk.py` (Phase 1) → `r2_object.py` (Phase 3)
- **Connectors:** `legistar.py`, `web_agenda.py` + resilience layer
- **Extractors:** `page_triage.py` (Stage A), `llm_extractor.py` (Stage B)
- **Enrichers:** `base_enricher.py` (null), `tx_cad_sos.py` (Phase 2)
- **Notifiers:** `html_digest.py` (Phase 1) → `email_digest.py` (Phase 2)

**Persistence** (`src/municipal_intel/persistence/`)
- SQLAlchemy 2.0 ORM
- SQLite (Phase 1) → PostgreSQL (Phase 2+)

---

## 📊 Data Flow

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

## 🎯 Phase 1 (Current) Goals

- ✅ Extract ≥95% of commercial projects from Coppell + Carrollton
- ✅ Zero hallucinations (100% verbatim grounded)
- ✅ Page triage ≥90% precision (discard 90%, keep relevant 90%)
- ✅ Cost ≤$0.10 per project
- ✅ Deterministic extraction (same PDF + same rules = same output)
- ✅ CLI functional (`run-city`, `extract-local`, `replay`, `digest`)
- ✅ Pytest suite with fixtures

---

## 📁 Configuration

### City Config (`configs/cities/tx_coppell.yaml`)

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
