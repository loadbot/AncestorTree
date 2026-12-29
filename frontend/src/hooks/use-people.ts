/**
 * @project AncestorTree
 * @file src/hooks/use-people.ts
 * @description React Query hooks for people data (includes unaccented search and scoped child creation)
 * @version 2.0.0
 * @updated 2026-12-29
 */

'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  getPeople,
  getPerson,
  createPerson,
  createPersonInFamily,
  updatePerson,
  deletePerson,
  searchPeopleAdvanced,
  getPeopleByGeneration,
  getStats,
} from '@/lib/supabase-data';
import type { CreatePersonInput, UpdatePersonInput } from '@/types';

// Query keys
export const peopleKeys = {
  all: ['people'] as const,
  lists: () => [...peopleKeys.all, 'list'] as const,
  list: (filters: Record<string, unknown>) => [...peopleKeys.lists(), filters] as const,
  details: () => [...peopleKeys.all, 'detail'] as const,
  detail: (id: string) => [...peopleKeys.details(), id] as const,
  search: (query: string, ignoreAccents = true) =>
    [...peopleKeys.all, 'search', query, ignoreAccents] as const,
  byGeneration: (gen: number) => [...peopleKeys.all, 'generation', gen] as const,
  stats: () => [...peopleKeys.all, 'stats'] as const,
};

// ─── Queries ──────────────────────────────────────────────────────────────────

export function usePeople() {
  return useQuery({
    queryKey: peopleKeys.lists(),
    queryFn: getPeople,
    staleTime: 5 * 60 * 1000,
  });
}

export function usePerson(id: string | undefined) {
  return useQuery({
    queryKey: peopleKeys.detail(id!),
    queryFn: () => getPerson(id!),
    enabled: !!id,
  });
}

export function useSearchPeople(query: string) {
  return useSearchPeopleAdvanced(query, true);
}

export function useSearchPeopleAdvanced(query: string, ignoreAccents = true) {
  return useQuery({
    queryKey: peopleKeys.search(query, ignoreAccents),
    queryFn: () => searchPeopleAdvanced(query, ignoreAccents),
    enabled: query.length >= 2,
  });
}

export function usePeopleByGeneration(generation: number) {
  return useQuery({
    queryKey: peopleKeys.byGeneration(generation),
    queryFn: () => getPeopleByGeneration(generation),
  });
}

export function useStats() {
  return useQuery({
    queryKey: peopleKeys.stats(),
    queryFn: getStats,
    staleTime: 5 * 60 * 1000,
  });
}

// ─── Mutations ────────────────────────────────────────────────────────────────

export function useCreatePerson() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreatePersonInput) => createPerson(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: peopleKeys.all });
    },
  });
}

export function useCreatePersonInFamily() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ input, familyId }: { input: CreatePersonInput; familyId: string }) =>
      createPersonInFamily(input, familyId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: peopleKeys.all });
      queryClient.invalidateQueries({ queryKey: ['families'] });
      queryClient.invalidateQueries({ queryKey: ['tree'] });
    },
  });
}

export function useUpdatePerson() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdatePersonInput }) =>
      updatePerson(id, input),
    onSuccess: (_, { id }) => {
      queryClient.invalidateQueries({ queryKey: peopleKeys.detail(id) });
      queryClient.invalidateQueries({ queryKey: peopleKeys.lists() });
      queryClient.invalidateQueries({ queryKey: ['tree'] });
    },
  });
}

export function useDeletePerson() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => deletePerson(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: peopleKeys.all });
      queryClient.invalidateQueries({ queryKey: ['families'] });
      queryClient.invalidateQueries({ queryKey: ['tree'] });
    },
  });
}
