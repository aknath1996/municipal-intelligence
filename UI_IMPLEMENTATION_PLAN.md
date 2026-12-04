# UI Implementation Plan — Municipal Intelligence

**Created:** December 3, 2026  
**Status:** Ready for Week 1 Kickoff  
**Estimated Timeline:** 8 weeks (Phase 1 MVP)

---

## 🎯 Your Goal

Build a **world-class UI** that:
- ✅ Feels like **consumer-grade** (not clunky enterprise software)
- ✅ **Zero scrolling** (dense, scannable layouts)
- ✅ **Sub-100ms interactions** (speed obsession)
- ✅ **Mobile-first responsive** (but optimized for desktop)
- ✅ **Team collaboration** from day 1
- ✅ **Real-time 7:00 AM alerts** (push + email + in-app)
- ✅ **Powerful exports** (CSV → Salesforce, PDF → sharing)

---

## 📊 Strategic Recommendation

### Tech Stack (Best-in-Class for B2B SaaS)
```
Frontend         Next.js 15 (App Router) + React 19.2
├── Auth         Clerk 7.4 (passwordless, SSO-ready)
├── Forms        React Hook Form + Zod (type-safe)
├── State        TanStack React Query (server state caching)
├── Tables       TanStack Table v8 (sortable, paginated, virtualized)
├── Styling      Tailwind CSS 3.4 (utility-first, responsive)
├── Real-Time    Upstash Redis (serverless, 7 AM digest)
├── Search       Algolia (faceted search, typo-tolerant)
├── Charts       Recharts (permit trends, heatmaps)
├── Export       jsPDF + Papa Parse (PDF + CSV)
└── Hosting      Vercel (auto-deploy, Edge Functions, Analytics)
```

### Why This Beats Alternatives
| Factor | Your Stack | Why It Wins |
|--------|-----------|-----------|
| **Speed** | Vercel Edge + React Query caching | Algolia <200ms search, cached dashboard <500ms |
| **Developer Experience** | TypeScript + Server Components | Type safety prevents bugs, Server Components = security |
| **Real-Time** | Upstash (serverless) | Trigger 7:00 AM digest automatically, no VM management |
| **Scalability** | Vercel + TanStack | Auto-scales, virtualizes 10K+ permit rows |
| **Search** | Algolia + facets | 85% signal (vs. Shovels' 5%) = business enabler |
| **Cost** | $200–500/month total | vs. competitors' $2K–5K/month |

---

## 🏗️ Architecture: Dense, No-Scroll Design

### Core Principle: Maximize Viewport Usage
You mentioned: **"I do not like scrolling"**

**Solution:** Every critical screen fits in one viewport (1920×1080).

#### Dashboard (7:00 AM View)
```
┌─ STICKY ───────────────────────────────────────────────┐
│ [Logo] [Search] [City Filter] [User Menu] [Settings]   │
└────────────────────────────────────────────────────────┘

┌─ TODAY'S DIGEST ────────────────────────────────────────┐
│                                                         │
│ Welcome back, Aknath! Your 7:00 AM digest is ready. 🚨 │
│                                                         │
│ ┌──────────────┬──────────────┬──────────────┐          │
│ │ 7 Today      │ 34 This Week │ $14.2M Value │          │  ← 4-box KPIs
│ └──────────────┴──────────────┴──────────────┘          │
│                                                         │
│ COMPACT ALERT CARDS (max 15 visible, truncated)        │
│ ┌────────────────────────────────────────────────────┐  │
│ │ PD-214R11-C | Coppell | APPROVED ✓                 │  │
│ │ 5 acres | 25k sqft | $2.3M                         │  │
│ │ [MEDICAL_BUILD_OUT] [COMMERCIAL_HVAC] [+2]        │  │
│ │ "New medical clinic at corner of Main & Oak..."    │  │  ← Verbatim quote
│ │ [Save] [View] [Export]                             │  │
│ └────────────────────────────────────────────────────┘  │
│ (more compact cards...)                                │
│                                                         │
└────────────────────────────────────────────────────────┘

┌─ STICKY ACTION BAR ────────────────────────────────────┐
│ [View All Alerts] ———— [Configure Alerts] ———— [Export]│
└────────────────────────────────────────────────────────┘
```

**Why This Works:**
- ✅ All critical info **without scrolling** (7 alerts visible)
- ✅ KPIs at-a-glance (7 today, 34 week, $14.2M value)
- ✅ Trade badges truncated ("+3 more" instead of list)
- ✅ Sticky navbar + action bar (never chase UI)
- ✅ Hover to expand card (progressive disclosure)

#### Permit Browser (Table + Filters)
```
┌─ STICKY FILTER BAR ────────────────────────────────────┐
│ [Search] [City ▼] [Trade ▼] [Stage ▼] [Date Range ▼]  │
└────────────────────────────────────────────────────────┘

┌─ VIRTUALIZED TABLE ────────────────────────────────────┐
│ ID           | City       | Stage    | Acreage | Trade  │  ← Sortable
│──────────────┼────────────┼──────────┼─────────┼────────│
│ PD-214R11-C  │ Coppell    │ APPROVED │ 5 ac    │ MEDICAL│     Rows
│ PLAT-2026-45 │ Carrollton │ PENDING  │ 2.3 ac  │ PAVING │     15
│ ...          │ ...        │ ...      │ ...     │ ...    │  per
│              │            │          │         │        │  page
└────────────────────────────────────────────────────────┘    only

[Previous] [1] [2] [3] [Next] ——— [Export All Permits]
```

**Why This Works:**
- ✅ Scroll **within table only**, not page
- ✅ Filters sticky at top (easy to refine)
- ✅ 15 rows/page (pagination, not infinite scroll)
- ✅ Sortable columns (click header)
- ✅ Export always visible (sticky button)

---

## 🛠️ Week-by-Week Breakdown

### Week 1-2: Foundation
**Goal:** Landing page + auth + dashboard

#### Week 1 Deliverables
- [ ] Scaffold Next.js 15 app
- [ ] Configure Clerk auth
- [ ] Public landing page (hero, 3 features, pricing CTA)
- [ ] E2E test: landing page loads & CTA works
- [ ] Deploy to Vercel
- [ ] Lighthouse >90 (desktop & mobile)

**Output:** http://minlane.com (deployed, shareable)

#### Week 2 Deliverables
- [ ] Sign-up flow (Clerk, email validation)
- [ ] Dashboard (today's digest, 4-box KPIs)
- [ ] Protected routes (middleware.ts)
- [ ] E2E test: sign-up → dashboard flow
- [ ] Dark mode toggle (optional)
- [ ] Error boundary + 404 page

**Output:** Beta testers can sign up and see dashboard

---

### Week 3-4: Permit Management
**Goal:** Permit browser + filtering + search

#### Week 3 Deliverables
- [ ] TanStack Table component (sortable, paginated)
- [ ] Mock permit data (100+ permits)
- [ ] Filter bar (city, trade, stage, date range)
- [ ] Search box (client-side filtering + Algolia prep)
- [ ] Virtualization (only 15 rows in DOM)
- [ ] E2E test: sort, filter, paginate

**Output:** Permit browser functional, fast (<100ms filter)

#### Week 4 Deliverables
- [ ] Algolia integration (index permits)
- [ ] Faceted search (city + trade counts)
- [ ] Typo tolerance ("medical clinic" == "medical build-out")
- [ ] Export to CSV (all visible permits)
- [ ] E2E test: search + export

**Output:** Sub-200ms search, export working

---

### Week 5-6: Alerts & Notifications
**Goal:** 7:00 AM digest + real-time alerts

#### Week 5 Deliverables
- [ ] Alert settings page (city + trade picker)
- [ ] Frequency presets (Daily, Weekly, As-it-happens)
- [ ] Save preferences to database
- [ ] Email digest generator (HTML template)
- [ ] E2E test: set alerts → email preview

**Output:** Alert preferences saved, email preview works

#### Week 6 Deliverables
- [ ] Upstash Redis integration (cron job for 7 AM)
- [ ] Real-time push notifications (WebSocket)
- [ ] In-app toast when alert arrives
- [ ] Email digest delivery (Resend)
- [ ] Activity feed (alerts sent, notes added)

**Output:** Digest arrives at 7:00 AM, users see toast + email

---

### Week 7-8: Polish & Team
**Goal:** Team features, export, production-ready

#### Week 7 Deliverables
- [ ] Team management (invite by email)
- [ ] Role-based access (viewer, editor, admin)
- [ ] Notes/annotations on permits
- [ ] Starred/saved permits
- [ ] E2E test: invite team member

**Output:** Multiple users can collaborate on same account

#### Week 8 Deliverables
- [ ] Export to PDF (formatted digest)
- [ ] CRM integration prep (Zapier webhooks)
- [ ] Performance audit (Lighthouse, Vercel Analytics)
- [ ] Security audit (OWASP top 10)
- [ ] E2E test suite (10+ tests)
- [ ] README + deployment docs

**Output:** Phase 1 MVP complete, ready for GA

---

## 📋 Week 1 Checklist (Get Started Today)

### Day 1: Setup
```bash
# 1. Create UI directory
cd C:\Users\aknat\municipal-intelligence
npx create-next-app@latest asha-ui-municipal \
  --typescript \
  --tailwind \
  --app \
  --src-dir

# 2. Install core dependencies
cd asha-ui-municipal
npm install @clerk/nextjs stripe @tanstack/react-query zod react-hook-form lucide-react sonner

# 3. Add dev dependencies
npm install --save-dev @playwright/test prettier

# 4. Create .env.local (from Clerk dashboard)
# NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_***
# CLERK_SECRET_KEY=sk_test_***
```

### Day 2: Clerk Setup
```bash
# 1. Create account at https://dashboard.clerk.com
# 2. Get keys, add to .env.local
# 3. Create src/middleware.ts (copy from UI_QUICK_START.md)
# 4. Create src/app/layout.tsx (Clerk provider)

npm run dev
# Should boot at http://localhost:3000
```

### Day 3: Landing Page
```bash
# Create src/app/page.tsx (hero + features + CTA)
# Should include:
# - minlane logo + tagline
# - Hero text ("Real-Time Municipal Intelligence...")
# - 3 features (Real-Time, 85% Signal, Team Collab)
# - Pricing box ($500/month)
# - Sign-up CTA

npm run lint
npm run typecheck
npm run build
```

### Day 4: First Test
```bash
# Create e2e/landing.spec.ts
# Test: landing page loads and CTA visible
npx playwright test

# Expect: test passes
```

### Day 5: Deploy
```bash
# Install Vercel CLI
npm install -g vercel

# Deploy to Vercel
vercel login
vercel deploy --prod

# Share URL with 10 beta users
# Track sign-up CTR (target: >5%)
```

---

## 🎨 Component Checklist

By end of Week 2, you should have:

### UI Primitives (src/components/ui/)
- [ ] Button.tsx (primary, secondary, ghost, destructive sizes)
- [ ] Input.tsx (text, with label, error state)
- [ ] Card.tsx (wrapper, hover effect)
- [ ] Badge.tsx (color-coded, dismissible)
- [ ] Modal.tsx (keyboard escape, focus trap)
- [ ] Dropdown.tsx (menu, keyboard nav)
- [ ] Table.tsx (sortable, paginated)

### Layout Components (src/components/layout/)
- [ ] Navbar.tsx (sticky, search, user menu)
- [ ] Sidebar.tsx (navigation, filters)
- [ ] Footer.tsx (links, legal)

### Business Components (src/components/*)
- [ ] PermitCard.tsx (ID, stage, KPIs, trades, actions)
- [ ] AlertDigest.tsx (today's alerts, 4-box stats)
- [ ] AlertSettings.tsx (city + trade picker, frequency)
- [ ] ExportModal.tsx (CSV/PDF options, date range)

---

## 🚀 Success Metrics (Track Weekly)

| Week | Metric | Target |
|------|--------|--------|
| 1 | Landing page deployed | ✅ Live |
| 1 | Lighthouse score (desktop) | >90 |
| 1 | WAVE accessibility check | 0 errors |
| 2 | Sign-up flow working | ✅ Complete |
| 2 | Dashboard loads (cached) | <500ms |
| 2 | Sign-up → dashboard | <24h (time to aha) |
| 3 | Permit browser search | <100ms |
| 3 | Export to CSV | ✅ Working |
| 4 | Algolia search | <200ms, typo-tolerant |
| 5 | Alert settings saved | ✅ Persisted |
| 6 | 7 AM digest sent | 100% delivery rate |
| 6 | Real-time push notification | <5s latency |
| 7 | Team invite working | ✅ Email sent |
| 8 | Phase 1 MVP complete | 10+ E2E tests passing |

---

## 💡 Key Principles to Remember

### 1. No Scrolling
- Dashboard fits one viewport (1920×1080)
- Pagination not infinite scroll
- Virtualized tables (15 rows visible, scroll within)
- Sticky navbar + action bar

### 2. Speed Obsession
- Target: FCP <1s, LCP <2s, CLS <0.1
- Cache on client (React Query)
- Algolia for search (<200ms)
- Export as background job
- Vercel Analytics (monitor weekly)

### 3. Minimal Friction
- 3-step onboarding max
- Presets not options (Daily/Weekly/As-it-happens)
- Optimistic updates (UI responds immediately)
- Clear error messages with retry buttons

### 4. Mobile-First
- Responsive Tailwind (1 col → 2 → 4)
- PWA-ready (installable)
- Touch-friendly tap targets (48px)
- Same React code, responsive CSS

---

## 🔗 Reference Documents

| Document | Purpose |
|----------|---------|
| [CLAUDE.md](./CLAUDE.md) | System prompt, non-negotiable guardrails |
| [UI_STRATEGY.md](./docs/UI_STRATEGY.md) | Full design system, component examples |
| [UI_QUICK_START.md](./docs/UI_QUICK_START.md) | Copy-paste starter code (landing, dashboard, components) |
| [PHASE_1_CHECKLIST.md](./docs/PHASE_1_CHECKLIST.md) | Backend 8-week roadmap (coordinate timing) |
| [UI_RECOMMENDATION.md](./UI_RECOMMENDATION.md) | Executive summary (this strategy) |

---

## ❓ Common Questions

### Q: Should I hire a designer?
**A:** Not for Phase 1. Build MVP with component library (Button, Card, Badge). Phase 2 (Weeks 9-12): hire designer to formalize design system if needed. Budget: $5–10K.

### Q: What about dark mode?
**A:** Default to light mode. Add dark mode toggle in Phase 2 (Week 9) after user feedback. Store preference in Clerk metadata.

### Q: Should I use Shadcn/ui or build components?
**A:** Build from scratch (Tailwind utilities). It's faster to customize and you stay lightweight. Shadcn adds 50+ pre-built components (bloat for MVP).

### Q: How do I test complex components?
**A:** Use Playwright E2E tests (not unit tests). Test real user flows: sign-up → dashboard → search → export. Example in UI_QUICK_START.md.

### Q: What if Vercel goes down?
**A:** Vercel SLA is 99.95%. Use Datadog monitoring (Phase 2). For now, Vercel is reliable enough (better than self-hosting).

### Q: Should I support iOS/Android?
**A:** Phase 2 (Weeks 13-14). Build PWA first (installable on home screen). Then consider native wrappers (Capacitor or React Native).

---

## 🎯 Final Checklist Before Coding

- [ ] Read CLAUDE.md (system prompt)
- [ ] Read this document (UI implementation plan)
- [ ] Review UI_STRATEGY.md (design decisions)
- [ ] Review UI_QUICK_START.md (copy-paste setup)
- [ ] Create .env.local (Clerk keys)
- [ ] Run `npm run dev`
- [ ] Deploy landing page to Vercel
- [ ] Send to 10 beta users
- [ ] Track sign-up CTR (target: >5%)

---

## 🚀 Next Action

**Today:** Create Next.js app and configure Clerk  
**Tomorrow:** Build landing page  
**Friday:** Deploy to Vercel and share with beta users

---

**Status:** ✅ Ready to build.  
**Timeline:** 8 weeks (Phase 1 MVP).  
**Expected Cost:** $200–500/month (Vercel, Clerk, Algolia, Upstash).  
**Expected Revenue:** $500–3,500/month (1–7 subscribers at $500/month).  
**Break-Even:** 7 paying subscribers.

---

**Let's build something world-class.** 🚀
