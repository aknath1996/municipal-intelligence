"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "./api-client";
import { LeadFilters, Trade } from "./validators";

export function useAccount() {
  return useQuery({ queryKey: ["account"], queryFn: () => apiClient.getAccount(), retry: false });
}

export function useLeads(filters: LeadFilters = {}, enabled = true) {
  return useQuery({
    queryKey: ["leads", filters],
    queryFn: () => apiClient.getLeads(filters),
    enabled,
    retry: false,
  });
}

const PAGE_SIZE = 20;

export function useLeadPages(filters: Omit<LeadFilters, "limit" | "offset">, enabled = true) {
  return useInfiniteQuery({
    queryKey: ["leads", "pages", filters],
    queryFn: ({ pageParam }) => apiClient.getLeads({ ...filters, limit: PAGE_SIZE, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.projects.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
    enabled,
    retry: false,
  });
}

/** Saves the tenant's trade subscription; the server re-links matching leads immediately. */
export function useUpdateTrades() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (trades: Trade[]) => apiClient.updateTrades(trades),
    onSuccess: (account) => {
      client.setQueryData(["account"], account);
      return client.invalidateQueries({ queryKey: ["leads"] });
    },
  });
}
