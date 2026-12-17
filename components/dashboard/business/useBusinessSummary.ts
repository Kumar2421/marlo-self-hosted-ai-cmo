"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchJson } from "@/lib/query/fetchJson";
import { qk } from "@/lib/query/keys";
import type { BusinessRange, BusinessSummary } from "@/lib/domain/business/types";

/** The Business summary for the chosen range. Each range has its own cache entry. */
export function useBusinessSummary(projectId: string | undefined) {
  const [range, setRange] = useState<BusinessRange>(28);

  const query = useQuery({
    queryKey: qk.business(projectId, range),
    queryFn: () => fetchJson<BusinessSummary>(`/api/agents/business/summary?range=${range}`),
    enabled: Boolean(projectId),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
    range,
    setRange,
  };
}
