import { SearchX, RefreshCw } from "lucide-react";
import { Button } from "../ui/button";

export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-4" role="status" aria-label="Loading projects">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="animate-pulse space-y-3 rounded-xl border border-slate-200 bg-white p-5">
          <div className="h-5 w-2/3 rounded bg-slate-200" />
          <div className="h-4 w-1/3 rounded bg-slate-100" />
          <div className="h-4 w-full rounded bg-slate-100" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
      <SearchX aria-hidden className="mx-auto mb-3 h-8 w-8 text-slate-400" />
      <p className="font-medium text-slate-900">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-slate-600">{body}</p>
    </div>
  );
}

export function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-6 py-8 text-center">
      <p className="font-medium text-red-900">We could not load projects.</p>
      <p className="mt-1 text-sm text-red-800">Check your connection and try again.</p>
      <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
        <RefreshCw aria-hidden className="mr-2 h-4 w-4" /> Retry
      </Button>
    </div>
  );
}
