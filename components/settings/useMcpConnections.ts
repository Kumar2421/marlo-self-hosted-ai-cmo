"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { McpSettingsResponse, SettableLevel } from "@/lib/domain/mcp/connections";
import { fetchJson } from "@/lib/query/fetchJson";
import { qk } from "@/lib/query/keys";

const URL = "/api/settings/mcp";
const JSON_HEADERS = { "Content-Type": "application/json" };

/** The account's connected AI assistants. Changes refetch the list; failures reject with the server's error text. */
export function useMcpConnections() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: qk.mcpConnections() });

  const query = useQuery({
    queryKey: qk.mcpConnections(),
    queryFn: () => fetchJson<McpSettingsResponse>(URL),
  });

  const setLevelMutation = useMutation({
    mutationFn: ({ clientId, level }: { clientId: string; level: SettableLevel }) =>
      fetchJson<{ ok: true }>(URL, { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify({ clientId, level }) }),
    onSuccess: refresh,
  });

  const disconnectMutation = useMutation({
    mutationFn: (clientId: string) =>
      fetchJson<{ ok: true; providerRevoked: boolean }>(URL, {
        method: "DELETE",
        headers: JSON_HEADERS,
        body: JSON.stringify({ clientId }),
      }),
    onSuccess: refresh,
  });

  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch,
    setLevel: async (clientId: string, level: SettableLevel) => {
      await setLevelMutation.mutateAsync({ clientId, level });
    },
    disconnect: (clientId: string) => disconnectMutation.mutateAsync(clientId),
    isSaving: setLevelMutation.isPending || disconnectMutation.isPending,
  };
}
