import Link from "next/link";
import { DATA_DISCLAIMER, LEGAL } from "@/lib/legal";
import { SiteHeader } from "./site-header";
import { SampleBanner } from "../business/sample-banner";

interface AppShellProps {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  showBanner?: boolean;
}

export function AppShell({ title, subtitle, children, showBanner = true }: AppShellProps) {
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2 focus:shadow"
      >
        Skip to content
      </a>
      <SiteHeader />
      <main id="main" className="mx-auto w-full max-w-5xl flex-1 space-y-5 px-4 py-6 sm:px-6 sm:py-8">
        {title && (
          <div>
            <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">{title}</h1>
            {subtitle && <p className="mt-1 text-slate-600">{subtitle}</p>}
          </div>
        )}
        {showBanner && <SampleBanner />}
        {children}
      </main>
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto max-w-5xl space-y-2 px-4 py-5 text-sm text-slate-500 sm:px-6">
          <p className="text-xs leading-relaxed">{DATA_DISCLAIMER}</p>
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <span>© {new Date().getFullYear()} {LEGAL.entity}. Public commercial records only.</span>
            <Link href="/terms" className="hover:text-slate-700 hover:underline">
              Terms
            </Link>
            <Link href="/privacy" className="hover:text-slate-700 hover:underline">
              Privacy
            </Link>
            <Link href="/data-limitations" className="hover:text-slate-700 hover:underline">
              Data limitations
            </Link>
            <a href={`mailto:${LEGAL.contactEmail}`} className="hover:text-slate-700 hover:underline">
              Corrections &amp; removal requests
            </a>
          </p>
          <p>
            <a
              href="https://specroute.minlane.com/"
              className="font-medium text-primary-700 hover:underline"
            >
              SpecRoute by MinLane — DOT &amp; geosynthetic material intelligence
            </a>
          </p>
        </div>
      </footer>
    </div>
  );
}
