import Link from "next/link";

/** Shared typography for long-form legal pages. */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <article className="mx-auto max-w-3xl space-y-6 rounded-xl border border-slate-200 bg-white p-6 text-slate-800 sm:p-10">
      <header className="space-y-1 border-b border-slate-200 pb-4">
        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">{title}</h1>
        <p className="text-sm text-slate-500">Last updated {updated}</p>
      </header>
      <div className="space-y-6 text-[15px] leading-relaxed [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-slate-900 [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1">
        {children}
      </div>
      <footer className="border-t border-slate-200 pt-4 text-sm text-slate-500">
        See also <Link href="/terms" className="text-primary-700 underline">Terms of Service</Link>,{" "}
        <Link href="/privacy" className="text-primary-700 underline">Privacy Policy</Link> and{" "}
        <Link href="/data-limitations" className="text-primary-700 underline">Data limitations</Link>.
      </footer>
    </article>
  );
}
