"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchJson } from "@/lib/query/fetchJson";
import { qk } from "@/lib/query/keys";
import type { GbpConnectionStatus, GbpLocation } from "@/lib/domain/business/gbpTypes";

const CONNECTION_URL = "/api/agents/business/connection";

export type GbpSyncResult = { ok: boolean; apiState: string; rows: number; message: string | null };

/** The Google Business Profile connection for the project, plus the actions that change it. */
export function useGbpConnection(projectId: string | undefined) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(0);

  const query = useQuery({
    queryKey: qk.gbpConnection(projectId),
    queryFn: () => fetchJson<GbpConnectionStatus>(CONNECTION_URL),
    enabled: Boolean(projectId),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
  });

  async function run<T>(action: () => Promise<T>): Promise<T> {
    setPending((n) => n + 1);
    try {
      return await action();
    } finally {
      setPending((n) => n - 1);
    }
  }

  /** Business numbers depend on the connection, so they are refreshed after any change. */
  function refreshBusiness() {
    return queryClient.invalidateQueries({ queryKey: ["project", projectId, "business"] });
  }

  function selectLocation(location: GbpLocation) {
    return run(async () => {
      await fetchJson<unknown>(CONNECTION_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locationName: location.name, locationTitle: location.title }),
      });
      await query.refetch();
    });
  }

  function syncNow() {
    return run(async () => {
      const result = await fetchJson<GbpSyncResult>("/api/agents/business/sync", { method: "POST" });
      await query.refetch();
      await refreshBusiness();
      return result;
    });
  }

  function disconnect() {
    return run(async () => {
      await fetchJson<unknown>("/api/auth/google-business/disconnect", { method: "POST" });
      await query.refetch();
      await refreshBusiness();
    });
  }

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
    selectLocation,
    syncNow,
    disconnect,
    busy: pending > 0,
  };
}
