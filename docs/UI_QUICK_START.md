# Municipal Intelligence UI — Quick Start Setup

## 🚀 Week 1-2 Implementation Sprint

### Step 1: Create the UI Repository
```bash
# Navigate to workspace
cd C:\Users\aknat\municipal-intelligence

# Create UI directory
mkdir -p asha-ui-municipal
cd asha-ui-municipal

# Initialize Next.js 15
npx create-next-app@latest . \
  --typescript \
  --tailwind \
  --app \
  --src-dir \
  --eslint \
  --no-git \
  --no-git \
  --import-alias '@/*'
```

### Step 2: Install Core Dependencies
```bash
npm install \
  @clerk/nextjs@7.4.3 \
  stripe@22.2.1 \
  @tanstack/react-query@5.56.2 \
  @tanstack/react-table@8.17.1 \
  zod@4.4.3 \
  react-hook-form@7.52.0 \
  @upstash/redis@1.28.5 \
  algoliasearch@4.24.0 \
  react-instantsearch@7.5.0 \
  recharts@2.12.0 \
  jspdf@2.5.1 \
  html2canvas@1.4.1 \
  papaparse@5.4.1 \
  lucide-react@1.17.0 \
  sonner@1.3.1

npm install --save-dev \
  @playwright/test@1.62.0 \
  @types/papaparse@5.4.1 \
  prettier@3.2.5
```

### Step 3: Set Up Environment Variables
Create `.env.local`:
```bash
# Clerk Authentication
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_***
CLERK_SECRET_KEY=sk_test_***

# Stripe (Subscription Management)
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_***
STRIPE_SECRET_KEY=sk_test_***

# Backend API
NEXT_PUBLIC_API_URL=http://localhost:8000

# Upstash Redis (Real-time Alerts)
UPSTASH_REDIS_REST_URL=https://***
UPSTASH_REDIS_REST_TOKEN=***

# Algolia Search (Optional Phase 2)
NEXT_PUBLIC_ALGOLIA_APP_ID=***
NEXT_PUBLIC_ALGOLIA_SEARCH_API_KEY=***
```

### Step 4: Configure Clerk Auth
Create `src/middleware.ts`:
```typescript
import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server';

const isPublicRoute = createRouteMatcher([
  '/',
  '/sign-in(.*)',
  '/sign-up(.*)',
  '/pricing(.*)',
  '/about(.*)',
]);

export default clerkMiddleware(async (auth, req) => {
  if (!isPublicRoute(req)) {
    await auth.protect();
  }
});

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes
    '/(api|trpc)(.*)',
  ],
};
```

Create `src/app/layout.tsx`:
```typescript
import type { Metadata } from 'next';
import { ClerkProvider } from '@clerk/nextjs';
import './globals.css';

export const metadata: Metadata = {
  title: 'minlane — Municipal Intelligence for Real Estate',
  description: 'Real-time permit & zoning alerts for commercial brokers',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ClerkProvider>
      <html lang="en">
        <body>{children}</body>
      </html>
    </ClerkProvider>
  );
}
```

### Step 5: Create Core UI Components

#### Button Component (`src/components/ui/button.tsx`)
```typescript
import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'destructive';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  isLoading = false,
  children,
  className,
  ...props
}: ButtonProps) {
  const baseStyles =
    'font-semibold rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed';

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
      className={`${baseStyles} ${variants[variant]} ${sizes[size]} ${className || ''}`}
      disabled={isLoading || props.disabled}
      {...props}
    >
      {isLoading ? '⏳' : children}
    </button>
  );
}
```

#### Card Component (`src/components/ui/card.tsx`)
```typescript
import React from 'react';

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

export function Card({ children, className, ...props }: CardProps) {
  return (
    <div
      className={`p-4 border border-gray-200 rounded-lg hover:shadow-md transition-shadow ${className || ''}`}
      {...props}
    >
      {children}
    </div>
  );
}
```

#### Empty State Component (`src/components/common/empty-state.tsx`)
```typescript
export function EmptyState({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12">
      <div className="mb-4 text-4xl">{icon}</div>
      <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
      <p className="text-sm text-gray-500 mt-1">{description}</p>
    </div>
  );
}
```

### Step 6: Create Landing Page (`src/app/page.tsx`)
```typescript
import { Button } from '@/components/ui/button';
import { SignUpButton } from '@clerk/nextjs';

export default function Home() {
  return (
    <main className="min-h-screen bg-gradient-to-br from-white to-gray-50">
      {/* Navbar */}
      <nav className="sticky top-0 bg-white/80 backdrop-blur border-b border-gray-200">
        <div className="max-w-6xl mx-auto px-6 py-4 flex justify-between items-center">
          <h1 className="text-2xl font-bold text-gray-900">minlane</h1>
          <SignUpButton>
            <Button>Get Started</Button>
          </SignUpButton>
        </div>
      </nav>

      {/* Hero */}
      <section className="max-w-6xl mx-auto px-6 py-16 text-center">
        <h2 className="text-4xl font-bold text-gray-900 mb-6">
          Real-Time Municipal Intelligence for Commercial Real Estate
        </h2>
        <p className="text-xl text-gray-600 mb-8 max-w-2xl mx-auto">
          Get 7:00 AM alerts on new permits, zoning cases, and development projects
          in your target markets. 85% signal, 97% margins.
        </p>
        <SignUpButton>
          <Button size="lg">Start Free Trial</Button>
        </SignUpButton>
      </section>

      {/* Features */}
      <section className="bg-gray-100 py-16">
        <div className="max-w-6xl mx-auto px-6">
          <h3 className="text-3xl font-bold text-gray-900 mb-12 text-center">
            Why minlane Wins
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {[
              {
                icon: '⚡',
                title: 'Real-Time Alerts',
                description: 'Get notified instantly at 7:00 AM with curated deals.',
              },
              {
                icon: '🎯',
                title: '85% Signal',
                description: 'Hyperlocal intelligence, not spam. Only deals you care about.',
              },
              {
                icon: '📊',
                title: 'Team Collaboration',
                description: 'Annotate, export, and share with your team in seconds.',
              },
            ].map((feature, i) => (
              <div key={i} className="bg-white p-6 rounded-lg">
                <div className="text-3xl mb-3">{feature.icon}</div>
                <h4 className="font-bold text-gray-900 mb-2">{feature.title}</h4>
                <p className="text-gray-600 text-sm">{feature.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section className="max-w-6xl mx-auto px-6 py-16">
        <h3 className="text-3xl font-bold text-gray-900 mb-12 text-center">
          Simple Pricing
        </h3>
        <div className="max-w-sm mx-auto bg-white border border-gray-200 rounded-lg p-8">
          <h4 className="text-2xl font-bold text-gray-900">$500/month</h4>
          <p className="text-gray-600 text-sm mt-1">Per city, unlimited users</p>
          <ul className="text-sm text-gray-700 mt-6 space-y-2">
            <li>✓ Daily 7:00 AM alerts</li>
            <li>✓ Unlimited permit searches</li>
            <li>✓ Team collaboration</li>
            <li>✓ Export to CRM</li>
          </ul>
          <SignUpButton>
            <Button size="lg" className="w-full mt-6">
              Start Free Trial
            </Button>
          </SignUpButton>
        </div>
      </section>
    </main>
  );
}
```

### Step 7: Create Protected Dashboard (`src/app/(dashboard)/page.tsx`)
```typescript
import { currentUser } from '@clerk/nextjs/server';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/common/empty-state';

export default async function Dashboard() {
  const user = await currentUser();

  if (!user) {
    return <EmptyState icon="🔐" title="Not Logged In" description="Please sign in first." />;
  }

  return (
    <main className="min-h-screen bg-gray-50">
      {/* Navbar */}
      <nav className="sticky top-0 bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-6 py-4 flex justify-between items-center">
          <h1 className="text-2xl font-bold text-gray-900">minlane Dashboard</h1>
          <div className="text-sm text-gray-600">{user.emailAddresses[0]?.emailAddress}</div>
        </div>
      </nav>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-6 py-8">
        {/* Welcome Section */}
        <section className="mb-8">
          <h2 className="text-3xl font-bold text-gray-900">Welcome back, {user.firstName}! 👋</h2>
          <p className="text-gray-600 mt-2">Your 7:00 AM alert digest is ready.</p>
        </section>

        {/* Quick Stats Grid */}
        <section className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
          {[
            { label: 'Today\'s Alerts', value: '7' },
            { label: 'This Week', value: '34' },
            { label: 'Watched Cities', value: '3' },
            { label: 'Team Members', value: '1' },
          ].map((stat, i) => (
            <Card key={i}>
              <div className="text-3xl font-bold text-amber-600">{stat.value}</div>
              <div className="text-sm text-gray-600 mt-1">{stat.label}</div>
            </Card>
          ))}
        </section>

        {/* Today's Digest */}
        <section className="mb-8">
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-xl font-bold text-gray-900">Today's Digest</h3>
            <Button variant="secondary" size="sm">
              View All
            </Button>
          </div>
          <EmptyState
            icon="📋"
            title="No Alerts Yet"
            description="Set up your alert preferences to get started."
          />
        </section>

        {/* CTA */}
        <section className="bg-gradient-to-r from-amber-100 to-orange-100 p-8 rounded-lg">
          <h3 className="text-xl font-bold text-gray-900 mb-2">
            Get Your First Alert Today
          </h3>
          <p className="text-gray-600 mb-4">
            Choose your cities and trade triggers, and we'll send you curated alerts every morning.
          </p>
          <Button>Configure Alerts</Button>
        </section>
      </div>
    </main>
  );
}
```

### Step 8: Set Up Tailwind Configuration
Update `tailwind.config.ts`:
```typescript
import type { Config } from 'tailwindcss';

export default {
  content: [
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        amber: {
          50: '#FFFBEB',
          100: '#FEF3C7',
          200: '#FCD34D',
          300: '#FBBF24',
          400: '#F59E0B',
          500: '#F59E0B',
          600: '#D97706',
          700: '#B45309',
          800: '#92400E',
          900: '#78350F',
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
```

### Step 9: First E2E Test (`e2e/landing.spec.ts`)
```typescript
import { test, expect } from '@playwright/test';

test('landing page loads and displays CTA', async ({ page }) => {
  await page.goto('http://localhost:3000');
  
  // Check title
  await expect(page).toHaveTitle(/minlane/);
  
  // Check hero content
  await expect(page.locator('h2')).toContainText('Real-Time Municipal Intelligence');
  
  // Check CTA button
  const ctaButton = page.locator('button:has-text("Start Free Trial")').first();
  await expect(ctaButton).toBeVisible();
});

test('sign-up button navigates to Clerk sign-up', async ({ page }) => {
  await page.goto('http://localhost:3000');
  await page.locator('button:has-text("Get Started")').first().click();
  
  // Should redirect to Clerk
  await page.waitForURL(/sign-up/);
});
```

### Step 10: Run Locally
```bash
# Install dependencies (if not done)
npm install

# Start dev server
npm run dev

# In another terminal, run E2E tests
npx playwright test

# Open in browser
# http://localhost:3000
```

---

## 🎯 Week 2 Checklist

- [ ] Landing page deployed to Vercel
- [ ] Clerk auth working (sign-up, sign-in, sign-out)
- [ ] Dashboard loads for authenticated users
- [ ] Responsive design (mobile, tablet, desktop)
- [ ] Dark mode toggle (optional)
- [ ] E2E tests passing
- [ ] Lighthouse score >90 (desktop & mobile)
- [ ] WAVE accessibility check passing
- [ ] Copy reviewed (grammar, tone, clarity)

---

## 🚀 Week 3 Sprints

### Sprint 1: Permit Browser
- [ ] TanStack Table component
- [ ] Mock permit data
- [ ] Search + filter UI
- [ ] Pagination

### Sprint 2: Alert Management
- [ ] City + trade picker
- [ ] Save preferences
- [ ] 7:00 AM digest preview
- [ ] Email integration (Resend)

### Sprint 3: Team Features
- [ ] Invite UI
- [ ] Role-based permissions
- [ ] Team activity feed
- [ ] Export/share

---

## 📚 Reference Links

- **Next.js 15 Docs:** https://nextjs.org/docs
- **Clerk Docs:** https://clerk.com/docs
- **Tailwind CSS:** https://tailwindcss.com/docs
- **TanStack Query:** https://tanstack.com/query/latest
- **TanStack Table:** https://tanstack.com/table/v8/docs
- **Playwright:** https://playwright.dev

---

## 💡 Tips

1. **Keep components small.** One responsibility per file.
2. **Use TypeScript.** Type safety prevents bugs.
3. **Test early.** Write Playwright tests for critical flows.
4. **Monitor performance.** Check Vercel Analytics weekly.
5. **Ship often.** Small PRs (each day) > big PRs (each week).

---

**Next:** Start the dev server and deploy landing page to Vercel! 🚀
