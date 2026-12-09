"use client";

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "./api-client";
import { LeadFilters, LeadStatus, OnboardingInput, Trade } from "./validators";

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

export function useLeadCounts(enabled = true) {
  return useQuery({ queryKey: ["leads", "counts"], queryFn: () => apiClient.getCounts(), enabled, retry: false });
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

/** Saves which cities the company covers (null = all); leads are re-linked on the server. */
export function useSetServiceArea() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (cities: string[] | null) => apiClient.setServiceArea(cities),
    onSuccess: (account) => {
      client.setQueryData(["account"], account);
      return client.invalidateQueries({ queryKey: ["leads"] });
    },
  });
}

/** Moves a job between inbox tabs; lists and tab counts refresh afterwards. */
export function useSetStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, status }: { projectId: string; status: LeadStatus }) =>
      apiClient.setStatus(projectId, status),
    onSettled: () => client.invalidateQueries({ queryKey: ["leads"] }),
  });
}

/** Saves a 1-line team call note on a project (resurfaces in Follow up). */
export function useSetNote() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, note }: { projectId: string; note: string | null }) =>
      apiClient.setNote(projectId, note),
    onSettled: () => client.invalidateQueries({ queryKey: ["leads"] }),
  });
}

/** "Later": hides a job from Today until a date (null brings it back). */
export function useSnooze() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, until }: { projectId: string; until: string | null }) => apiClient.snooze(projectId, until),
    onSettled: () => client.invalidateQueries({ queryKey: ["leads"] }),
  });
}

/** Creates the company and starts the trial; the new account replaces the "no company" state. */
export function useCreateCompany() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: OnboardingInput) => apiClient.createCompany(input),
    onSuccess: (account) => {
      client.setQueryData(["account"], account);
      return client.invalidateQueries({ queryKey: ["leads"] });
    },
  });
}

export function useVerifyLicense() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (licenseNumber: string) => apiClient.verifyLicense(licenseNumber),
    onSuccess: (account) => client.setQueryData(["account"], account),
  });
}

/** On-demand lookup of a single Dallas/Fort Worth building permit on Accela; caches in Neon. */
export function useHydrateLead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => apiClient.hydrateLead(projectId),
    onSuccess: () => client.invalidateQueries({ queryKey: ["leads"] }),
  });
}

/** Saves the company's call-opener introduction for the whole team. */
export function useSetOutreachProfile() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (profile: string) => apiClient.setOutreachProfile(profile),
    onSuccess: (account) => client.setQueryData(["account"], account),
  });
}
