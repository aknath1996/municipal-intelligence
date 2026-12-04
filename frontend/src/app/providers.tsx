"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 5 * 60_000, gcTime: 10 * 60_000, retry: 1 } },
      })
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
