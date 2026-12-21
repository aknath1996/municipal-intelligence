"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AuthControls } from "./auth-controls";

const LINKS = [
  { href: "/feed", label: "Today", matches: ["/feed"] },
  { href: "/leads", label: "Leads", matches: ["/leads", "/pipeline"] },
  { href: "/rfq", label: "GC Quote Desk", matches: ["/rfq"] },
  { href: "/settings", label: "Settings", matches: ["/settings", "/digest"] },
];

export function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
        >
          <span
            aria-hidden
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-950 text-white shadow-sm ring-1 ring-slate-800"
          >
            <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M4 18V7l5 5 5-7 6 6v7" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="14" cy="5" r="1.5" fill="currentColor" stroke="none" className="text-sky-400" />
            </svg>
          </span>
          <span className="text-lg font-bold tracking-tight text-slate-950">MinLane</span>
        </Link>
        <nav aria-label="Primary" className="order-3 -mx-1 flex w-full items-center gap-1 overflow-x-auto px-1 sm:order-2 sm:mx-0 sm:w-auto sm:overflow-visible sm:px-0">
          {LINKS.map(({ href, label, matches }) => {
            const active = matches.includes(pathname);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 sm:px-3 sm:text-sm ${
                  active ? "bg-primary-50 text-primary-800" : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="order-2 sm:order-3">
          <AuthControls />
        </div>
      </div>
    </header>
  );
}
