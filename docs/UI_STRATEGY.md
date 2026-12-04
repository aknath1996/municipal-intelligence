# Municipal Intelligence — World-Class UI Strategy

## 1. Executive Summary

**Your Goal:** A B2B SaaS UI that feels consumer-grade. Your users (commercial brokers, real estate pros, contractors) spend all day in clunky municipal portals. When they open **minlane.com**, they should feel like they just stepped into the future.

**What You've Built in ProjectAsha:** A beautiful, mobile-first, encryption-aware Next.js app with Clerk auth, Stripe, and meticulous UX. This strategy **reuses that DNA** for Municipal Intelligence, but optimized for **commercial intelligence workloads** instead of family storytelling.

**Key Constraint You Mentioned:** "Do not like scrolling." → Maximize viewport usage. Prioritize dense, scannable layouts with minimal vertical overflow.

---

## 2. Tech Stack Recommendation

### Core Frontend (Phase 1)
```
Next.js 15 (App Router) + React 19.2
├── Clerk @7.4.3 (auth)
├── Stripe SDK (subscription management)
├── Tailwind CSS 3.4 (styling)
├── TypeScript 5.6 (type safety)
├── Zod (form validation)
├── Vercel Hosting (auto-deploy from main)
├── Prisma (optional: client-side state sync)
└── Playwright (E2E testing)
```

### Why This Stack (Lessons from ProjectAsha)
- ✅ **Next.js 15 App Router** — Server components for data fetching, SEO, security
- ✅ **React 19** — Latest hooks, concurrent rendering, better perf
- ✅ **Clerk** — Passwordless auth, enterprise SSO-ready, webhooks for sync
- ✅ **Tailwind 3.4** — Utility-first, responsive design, no CSS bloat
- ✅ **Zod** — Runtime validation (forms + API responses)
- ✅ **Vercel** — Automatic deployments, Edge Functions, Analytics built-in

### Cutting-Edge Additions for Municipal Intelligence

#### 1. **Real-Time & Notifications**
```
UpstashRedis (serverless Redis) + Socket.io OR Pusher
├── Trigger alerts the moment they hit 7:00 AM digest
├── Live permit status updates
├── Team mention notifications
└── Websocket-lite (Upstash uses REST polling fallback)
```

**Why:** Your business depends on real-time 7:00 AM alerts. Users should see a **push notification** + **in-app toast** + **email digest** in sync.

#### 2. **Performance Obsession** (Sub-100ms Interactions)
```
├── Next.js Image Optimization (auto WEBP, responsive)
├── Partial Pre-rendering (PPR) for dashboard
├── React Query (TanStack) for client-side state + caching
├── Virtualization for long lists (react-window or tanstack-table)
├── Service Worker for offline fallback
└── Web Vitals monitoring (Vercel Analytics)
```

**Why:** Commercial brokers are impatient. A 2-second dashboard load = churn. You need:
- FCP <1s, LCP <2s, CLS <0.1
- Instant search/filter response
- Smooth animations (60fps)

#### 3. **Advanced Search & Filtering**
```
Algolia OR Typesense (self-hosted)
├── Faceted search (city, trade, stage, date range)
├── Typo-tolerant autocomplete
├── Synonym mapping (e.g., "medical clinic" = "healthcare buildup")
└── Analytics on search queries (what are users looking for?)
```

**Why:** You mentioned "search" as a top priority. Generic DB filters will feel slow. Algolia/Typesense makes search *fast* and *intelligent*.

#### 4. **Rich Dashboards & Export**
```
├── TanStack Table v8 (sortable, paginated permit listings)
├── Recharts OR Chart.js (permit trends, trade heatmaps)
├── jsPDF + html2canvas (export to PDF)
├── Papa Parse (export to CSV for CRM import)
└── React-to-print (print-friendly views)
```

**Why:** Your users live in Excel and Salesforce. They need to **export everything** (permits, contacts, notes) to their CRM in 1 click.

#### 5. **Customization & Team Features**
```
├── User preferences (dark mode toggle, alert frequency, filters per city)
├── Saved searches (run search, save as "Medical Buildouts in Plano")
├── Notes/annotations on permits (collaborative markup)
├── Invite team members (role-based: viewer, editor, admin)
└── Activity feed (who added a note, who exported, audit trail)
```

**Why:** You mentioned "customization" as a priority. Power users want to set it once and never think about it again.

#### 6. **Mobile-First PWA**
```
├── Responsive design (mobile, tablet, desktop)
├── PWA (installable on home screen, offline read access)
├── Apple/Android app wrappers (optional Phase 2)
└── Touch-optimized interactions (larger tap targets, swipe gestures)
```

**Why:** Real estate brokers check permits on-site. PWA = app-like experience without app store friction.

---

## 3. UI Architecture (Atomic Design + Hexagonal Principles)

```
asha-ui/                                  # Next.js 15 app
├── CLAUDE.md                             # UI system prompt (non-negotiable rules)
├── package.json                          # React 19, Clerk, Stripe, Tailwind
├── tailwind.config.ts                    # Design tokens (colors, spacing, fonts)
│
├── app/                                  # Next.js 15 App Router (server-first)
│   ├── layout.tsx                        # Root layout (Clerk provider, theme)
│   ├── page.tsx                          # Public landing page
│   ├── (marketing)/                      # Public pages (pricing, about, blog)
│   ├── (auth)/                           # Auth pages (sign-up, sign-in)
│   └── (dashboard)/                      # Protected routes (dashboard, permits, etc.)
│       ├── layout.tsx                    # Dashboard layout (navbar + sidebar)
│       ├── page.tsx                      # Dashboard (alerts digest, quick stats)
│       ├── permits/                      # Permit browser
│       │   ├── page.tsx                  # Main permits table
│       │   └── [permit_id]/page.tsx      # Single permit detail + enrichment
│       ├── alerts/                       # Alert management
│       │   ├── page.tsx                  # Alert inbox
│       │   └── settings/page.tsx         # Alert preferences per city/trade
│       ├── projects/                     # Saved/starred permits
│       ├── team/                         # Team + invite management
│       ├── exports/                      # Export history + scheduled exports
│       └── settings/                     # User preferences, billing
│
├── components/                           # Reusable React components (atomic)
│   ├── ui/                               # Primitives (Button, Input, Modal, etc.)
│   │   ├── button.tsx
│   │   ├── input.tsx
│   │   ├── modal.tsx
│   │   ├── dropdown.tsx
│   │   ├── badge.tsx
│   │   ├── card.tsx
│   │   └── toast.tsx
│   │
│   ├── layout/                           # Structural components
│   │   ├── navbar.tsx                    # Top nav (logo, search, user menu)
│   │   ├── sidebar.tsx                   # Left sidebar (nav + filters)
│   │   └── footer.tsx                    # Footer (links, legal)
│   │
│   ├── dashboard/                        # Dashboard-specific components
│   │   ├── alerts-digest.tsx             # 7:00 AM digest widget
│   │   ├── quick-stats.tsx               # 4-box KPI summary
│   │   ├── permits-heatmap.tsx           # City/trade matrix
│   │   └── activity-feed.tsx             # Recent team activity
│   │
│   ├── permits/                          # Permit-specific components
│   │   ├── permit-table.tsx              # TanStack Table (sortable, paginated)
│   │   ├── permit-detail-card.tsx        # Single permit expanded view
│   │   ├── trade-badge.tsx               # Trade trigger badge (MEDICAL_BUILD_OUT, etc.)
│   │   ├── source-citation.tsx           # Verbatim quote + link to PDF
│   │   ├── enrichment-panel.tsx          # Corporate owner, CAD data, notes
│   │   └── export-modal.tsx              # PDF/CSV export options
│   │
│   ├── forms/                            # Form components
│   │   ├── alert-filter-form.tsx         # City + trade + stage picker
│   │   ├── invite-team-form.tsx          # Email + role selector
│   │   ├── export-form.tsx               # Date range + format picker
│   │   └── user-prefs-form.tsx           # Dark mode, frequency, etc.
│   │
│   └── common/                           # Utility components
│       ├── loading-skeleton.tsx
│       ├── empty-state.tsx
│       ├── error-boundary.tsx
│       └── feature-flag-badge.tsx
│
├── lib/                                  # Utility functions & hooks
│   ├── auth.ts                           # Clerk context + current user
│   ├── api-client.ts                     # Fetch wrapper + error handling
│   ├── validators.ts                     # Zod schemas (forms, API responses)
│   ├── errors.ts                         # App-wide error codes + toasts
│   ├── format.ts                         # Date, currency, address formatting
│   ├── hooks/
│   │   ├── useCurrentUser.ts
│   │   ├── useAlerts.ts
│   │   ├── usePermits.ts                 # TanStack Query (data fetching)
│   │   ├── useFilters.ts                 # URL-synced filter state
│   │   └── useRealTime.ts                # Upstash websocket subscription
│   │
│   ├── design-tokens.ts                  # Tailwind-safe color/spacing consts
│   └── constants.ts                      # Magic numbers, trade list, etc.
│
├── public/                               # Static assets
│   ├── logo.svg
│   ├── favicon.ico
│   └── screenshots/                      # Marketing screenshots
│
├── styles/                               # Global CSS
│   └── globals.css                       # Tailwind directives + overrides
│
└── tests/                                # E2E + component tests
    ├── e2e/
    │   ├── auth.spec.ts                  # Sign-up, sign-in flow
    │   ├── alerts.spec.ts                # Alert inbox + filtering
    │   ├── permits.spec.ts               # Permit search + export
    │   └── team.spec.ts                  # Invite + permissions
    │
    └── components/
        ├── permit-table.test.tsx
        └── alert-digest.test.tsx
```

---

## 4. Design System (Tailwind + Component Library)

### Color Palette
```css
/* Borrowed from ProjectAsha, adapted for commercial context */
--brand: #FBBF24;           /* Amber (primary action, CTA) */
--brand-dark: #D97706;      /* Darker amber (hover, focus) */
--surface: #FFFFFF;         /* Light mode background */
--surface-dark: #0F172A;    /* Dark mode background */
--text-primary: #111827;    /* Light mode text */
--text-secondary: #6B7280;  /* Light mode gray text */
--success: #10B981;         /* Green (approved permits) */
--warning: #F59E0B;         /* Orange (pending permits) */
--error: #EF4444;           /* Red (rejected permits) */
--info: #3B82F6;            /* Blue (info banners) */

/* Trade trigger badges (normalized, color-coded) */
--trade-hvac: #EC4899;      /* Pink */
--trade-paving: #8B5CF6;    /* Purple */
--trade-electrical: #EAB308; /* Yellow */
--trade-lighting: #06B6D4;  /* Cyan */
--trade-roofing: #D1D5DB;   /* Gray */
```

### Typography
```css
/* ProjectAsha uses Noto Sans (system fallback) */
font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;

/* Hierarchy */
h1 (2.25rem, bold)   - Page titles
h2 (1.875rem, bold)  - Section headers
h3 (1.5rem, semibold)- Subsections
body (1rem, regular) - Body text
caption (0.875rem)   - Helper text, timestamps
```

### Component Examples

#### Button (Minimal, Fast Feedback)
```tsx
// /components/ui/button.tsx
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'destructive';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export function Button({ 
  variant = 'primary', 
  size = 'md', 
  isLoading, 
  children, 
  ...props 
}: ButtonProps) {
  const baseStyles = 'font-semibold rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2';
  const variants = {
    primary: 'bg-amber-500 text-white hover:bg-amber-600 focus:ring-amber-500',
    secondary: 'bg-gray-200 text-gray-900 hover:bg-gray-300 focus:ring-gray-500',
    ghost: 'text-gray-700 hover:bg-gray-100 focus:ring-gray-500',
    destructive: 'bg-red-600 text-white hover:bg-red-700 focus:ring-red-500',
  };
  const sizes = {
    sm: 'px-3 py-1.5 text-sm',
    md: 'px-4 py-2 text-base',
    lg: 'px-6 py-3 text-lg',
  };

  return (
    <button 
      className={`${baseStyles} ${variants[variant]} ${sizes[size]} disabled:opacity-50 disabled:cursor-not-allowed`}
      disabled={isLoading || props.disabled}
      {...props}
    >
      {isLoading ? <Spinner size={size} /> : children}
    </button>
  );
}
```

#### Permit Card (Scannable, No Scroll)
```tsx
// /components/permits/permit-card.tsx
export function PermitCard({ permit }: { permit: ExtractedProject }) {
  return (
    <article className="p-4 border border-gray-200 rounded-lg hover:shadow-md transition-shadow">
      {/* Header: ID + Stage Badge */}
      <div className="flex justify-between items-start mb-2">
        <h3 className="font-bold text-gray-900">{permit.case_or_permit_id}</h3>
        <StageBadge stage={permit.stage} />
      </div>

      {/* Title + Address (1-line each, truncate overflow) */}
      <p className="text-sm font-semibold text-gray-700 truncate">{permit.project_title}</p>
      <p className="text-xs text-gray-500 truncate mb-3">{permit.site_address_or_intersection}</p>

      {/* KPIs: Acreage, Sqft, Valuation (inline, right-aligned) */}
      <div className="flex gap-4 text-xs text-gray-600 mb-3">
        {permit.acreage && <span>{permit.acreage} ac</span>}
        {permit.building_sqft && <span>{(permit.building_sqft / 1000).toFixed(1)}k sqft</span>}
        {permit.estimated_valuation_usd && <span>${(permit.estimated_valuation_usd / 1_000_000).toFixed(1)}M</span>}
      </div>

      {/* Trade Badges (horizontally scrollable if needed) */}
      <div className="flex gap-1 mb-3 flex-wrap">
        {permit.trade_triggers.slice(0, 3).map(trade => (
          <TradeBadge key={trade} trade={trade} />
        ))}
        {permit.trade_triggers.length > 3 && (
          <span className="text-xs bg-gray-100 text-gray-700 px-2 py-1 rounded">
            +{permit.trade_triggers.length - 3} more
          </span>
        )}
      </div>

      {/* Action Buttons (Save, Export, View) */}
      <div className="flex gap-2 justify-end">
        <Button variant="ghost" size="sm">Save</Button>
        <Button variant="primary" size="sm">View</Button>
      </div>
    </article>
  );
}
```

---

## 5. User Experience Principles (Minimal Friction)

### Zero Scrolling in Core Views
**Problem:** You hate scrolling. Solution: **Dense, card-based layouts with max viewport fill**.

```
Dashboard (7:00 AM view)
├── [STICKY] Navbar (search, user menu)
├── [GRID 2 COL] 
│   ├── Left: Today's Digest (4 cards, max 400px height)
│   ├── Right: Quick Stats + Heatmap (compact)
└── [BOTTOM] Action bar (export, filters)

Permits (Browse view)
├── [STICKY] Navbar + Filter bar
├── [TABLE] TanStack Table (virtualized, 15 rows visible)
│   └── Scroll *within table only*, not page
└── [STICKY] Export button (always visible at bottom)
```

### Speed Obsession
1. **Dashboard:** Render from cache on first load (PPR + React Query)
2. **Search:** Algolia autocomplete (ms response)
3. **Filters:** URL-synced (no server call needed)
4. **Exports:** Queued job (show notification, email when ready)
5. **Real-time alerts:** Websocket push (not polling)

### Minimal Decisions
- **On Alert Settings:** Show 3 presets (Daily, Weekly, As-it-happens) → one click
- **On Export:** Default to "Last 30 days, all cities, all trades" → preview → export
- **On Team Invite:** Name + email + role (viewer/editor) → done

### Accessibility (WCAG 2.1 AA)
- Keyboard navigation (Tab through all interactive elements)
- Color contrast (4.5:1 for text)
- Form labels (always associated)
- Error messages (linked to form field)
- Keyboard shortcuts cheat sheet (press `?` to open)

---

## 6. Phase Breakdown

### Phase 1 (8 weeks) — Core MVP UI
- [x] Scaffold Next.js 15 + Clerk + Tailwind
- [ ] Public landing page + pricing
- [ ] Auth flow (sign-up, sign-in, MFA)
- [ ] Dashboard (today's digest, quick stats)
- [ ] Permit browser (table + filters)
- [ ] Alert settings (city + trade picker)
- [ ] Export to CSV/PDF
- [ ] E2E tests (Playwright)

### Phase 2 (4 weeks) — Advanced Features
- [ ] Real-time alerts (Upstash + toast)
- [ ] Team management (invite, roles)
- [ ] Saved searches + starred permits
- [ ] Notes/annotations on permits
- [ ] Dark mode (persistent preference)
- [ ] PWA (installable)

### Phase 3 (2 weeks) — Polish & Scale
- [ ] Mobile app wrappers (Capacitor or React Native)
- [ ] Advanced analytics (heatmaps, trends)
- [ ] Webhooks for CRM integration (Zapier, Make)
- [ ] A/B testing (Vercel Experiments)
- [ ] Multi-language support (later)

---

## 7. Performance Targets

| Metric | Target | How to Hit It |
|--------|--------|--------------|
| **FCP** (First Contentful Paint) | <1s | Server-render layout, defer JS |
| **LCP** (Largest Contentful Paint) | <2s | Image optimization, PPR for dashboard |
| **CLS** (Cumulative Layout Shift) | <0.1 | Fixed banner heights, reserved space for ads/notifications |
| **TTI** (Time to Interactive) | <3s | Code-split routes, lazy load heavy components |
| **Search** | <200ms | Algolia/Typesense with facets |
| **Export** | <1s (queued) | Background job, email notification |
| **Dashboard** | <500ms cached | React Query stale-while-revalidate |

**How to Measure:** Vercel Analytics (automatically integrated). Check Core Web Vitals in real-time.

---

## 8. Recommended Libraries (Cutting-Edge but Stable)

```json
{
  "dependencies": {
    "next": "^16.2.7",
    "react": "^19.2.7",
    "react-dom": "^19.2.7",
    "clerk": "^7.4.3",
    "stripe": "^22.2.1",
    
    // State + Data Fetching
    "@tanstack/react-query": "^5.56.2",
    "@tanstack/react-table": "^8.17.1",
    
    // Forms + Validation
    "zod": "^4.4.3",
    "react-hook-form": "^7.52.0",
    
    // Real-time
    "@upstash/redis": "^1.28.5",
    "pusher": "^5.2.1",
    
    // Search
    "algoliasearch": "^4.24.0",
    "react-instantsearch": "^7.5.0",
    
    // Charts
    "recharts": "^2.12.0",
    
    // Export
    "jspdf": "^2.5.1",
    "html2canvas": "^1.4.1",
    "papaparse": "^5.4.1",
    
    // UI Icons
    "lucide-react": "^1.17.0",
    
    // Notifications
    "sonner": "^1.3.1",
    "react-hot-toast": "^2.4.1"
  },
  "devDependencies": {
    "typescript": "^5.6.3",
    "tailwindcss": "^3.4.14",
    "@playwright/test": "^1.62.0",
    "eslint": "^10.8.0",
    "prettier": "^3.2.5"
  }
}
```

---

## 9. What NOT to Do (Lessons from ProjectAsha Failures Avoided)

| Mistake | What Went Wrong | How We Fix It |
|---------|-----------------|---------------|
| **Onboarding bloat** | Tried to collect too many fields | 3-step max: email → city + trades → dashboard |
| **Too many options** | Settings page paralyzed users | Presets (Daily/Weekly/As-it-happens) + 1 custom |
| **Scroll overload** | Infinite scrolling in permits | Pagination (20 per page) + virtualization |
| **Missing error context** | Generic "Error" toasts | Specific codes (EXPORT_FAILED_NETWORK) + retry UI |
| **Dark mode default** | Assumed dark mode universal | Light default, opt-in toggle, persist to Clerk metadata |
| **Unencrypted on client** | Sent PII to browser | Server-side decryption only (back-end concern, not UI) |
| **Race conditions** | Concurrent exports crashed | Deduplication + idempotency keys in API calls |

---

## 10. Getting Started (Week 1)

### 1. Create the UI Repository
```bash
# In C:\Users\aknat\municipal-intelligence-ui
npx create-next-app@latest . --typescript --tailwind --app --no-git
```

### 2. Add Core Dependencies
```bash
npm install @clerk/nextjs @tanstack/react-query @tanstack/react-table zod react-hook-form
npm install --save-dev typescript-eslint prettier @playwright/test
```

### 3. Set Up Clerk
```bash
# Create app at https://dashboard.clerk.com
# Add NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY to .env
```

### 4. Build 3 Pages
- **`/` (Landing)** — 1-minute pitch, features, pricing, sign-up CTA
- **`/sign-up`** — Clerk auth
- **`/(dashboard)`** — Protected dashboard (alerts digest + permit browser)

### 5. First Component: Permit Card
```tsx
// See permit-card.tsx example above
// Test with mock data first
```

### 6. First Test
```bash
# /e2e/landing.spec.ts
test('landing page loads and CTA works', async ({ page }) => {
  await page.goto('/');
  await page.click('text=Get Started');
  expect(page.url()).toContain('/sign-up');
});
```

---

## 11. Design Review Checklist (Before Shipping Each Page)

- [ ] **Performance:** Lighthouse score >90 (desktop & mobile)
- [ ] **Accessibility:** WAVE tool shows no errors
- [ ] **Mobile:** Looks good on iPhone SE (375px width)
- [ ] **Dark Mode:** Toggle works, persists
- [ ] **Error States:** Broken images, failed API calls, timeouts
- [ ] **Empty States:** No data yet (new user, no alerts, etc.)
- [ ] **Loading:** Skeletons show during data fetch
- [ ] **Copy:** No jargon, 8th-grade reading level
- [ ] **Keyboard:** Tab through all interactive elements
- [ ] **Print:** Page exports to PDF cleanly

---

## Summary

Your UI strategy:
1. **Stack:** Next.js 15 + React 19 + Clerk + Tailwind + Algolia + Upstash
2. **Principles:** No scrolling, sub-100ms interactions, minimal decisions
3. **Architecture:** Atomic components, server-first, state machine for flows
4. **Target:** Consumer-grade UX in a B2B SaaS context
5. **Timeline:** 8 weeks (Phase 1 MVP), 4 weeks (Phase 2 polish), 2 weeks (Phase 3 scale)

**Next:** Read CLAUDE.md, scaffold the Next.js app, and build the landing page. 🚀
