"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AuthControls } from "./auth-controls";

const LINKS = [
  { href: "/feed", label: "Today" },
  { href: "/leads", label: "All leads" },
  { href: "/digest", label: "Daily digest" },
  { href: "/settings", label: "Settings" },
];

export function SiteHeader() {
  const pathname = usePathname();
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
        >
          <span aria-hidden className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-600 text-sm font-bold text-white">
            M
          </span>
          <span className="text-lg font-bold text-slate-900">MinLane</span>
        </Link>
        <nav aria-label="Primary" className="order-3 -mx-1 flex w-full items-center gap-1 overflow-x-auto px-1 sm:order-2 sm:mx-0 sm:w-auto sm:overflow-visible sm:px-0">
          {LINKS.map(({ href, label }) => {
            const active = pathname === href;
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
