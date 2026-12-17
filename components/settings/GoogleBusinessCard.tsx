"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import BrandIcon from "@/components/settings/BrandIcon";
import { BTN_GHOST, BTN_PRIMARY, BTN_SECONDARY, CARD, ConnectedChip } from "@/components/settings/ui";
import { useGbpConnection } from "@/components/dashboard/business/useGbpConnection";
import type { GbpLocation } from "@/lib/domain/business/gbpTypes";

const CONNECT_URL = "/api/auth/google-business/connect?return=settings";
const FAILED = "Could not update Google Business Profile. Try again.";

function formatSynced(iso: string | null): string {
  if (!iso) return "Not synced yet";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Not synced yet";
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export default function GoogleBusinessCard({ projectId }: { projectId: string | undefined }) {
  const gbp = useGbpConnection(projectId);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const data = gbp.data;
  const state = data?.state;

  async function handleSelect(location: GbpLocation) {
    setActionError(null);
    try {
      await gbp.selectLocation(location);
    } catch {
      setActionError(FAILED);
    }
  }

  async function handleSync() {
    setActionError(null);
    setNotice(null);
    try {
      const result = await gbp.syncNow();
      setNotice(result.message);
    } catch {
      setActionError(FAILED);
    }
  }

  async function handleDisconnect() {
    setActionError(null);
    setNotice(null);
    try {
      await gbp.disconnect();
    } catch {
      setActionError(FAILED);
    }
  }

  function renderBody() {
    if (!projectId) {
      return (
        <div className="rounded-lg border border-ui-border bg-ui-surface-muted px-3 py-2 text-xs text-ui-muted">
          Select or create a project before connecting Google.
        </div>
      );
    }

    if (gbp.isLoading) {
      return (
        <div className="space-y-2" aria-hidden="true">
          <div className="h-4 w-48 animate-pulse rounded bg-ui-surface-sunken" />
          <div className="h-4 w-64 animate-pulse rounded bg-ui-surface-sunken" />
        </div>
      );
    }

    if (gbp.error && !data) {
      return (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-ui-danger-text">
          <span className="min-w-0">Could not load your Google Business Profile connection.</span>
          <button type="button" onClick={() => gbp.refetch()} className={BTN_GHOST}>
            Retry
          </button>
        </div>
      );
    }

    if (!data) return null;

    const actions = (
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={handleDisconnect} disabled={gbp.busy} className={BTN_GHOST}>
          Disconnect
        </button>
      </div>
    );

    const notices = (
      <>
        {actionError && (
          <div role="alert" className="text-[12px] text-ui-danger-text">
            {actionError}
          </div>
        )}
        {notice && <div className="text-[12px] text-ui-muted">{notice}</div>}
      </>
    );

    if (state === "not_connected") {
      return (
        <div className="space-y-3">
          <p className="text-[12px] text-ui-muted">
            See calls, website clicks and directions from your Google profile in the Business tab.
          </p>
          <a href={CONNECT_URL} className={BTN_PRIMARY}>
            Connect
          </a>
        </div>
      );
    }

    if (state === "needs_location") {
      return (
        <div className="space-y-3">
          <div className="text-[13px] font-medium text-ui-text">Pick the business to track</div>
          {data.locations.length === 0 ? (
            <>
              <p className="text-[12px] text-ui-muted">No business locations found for this Google account.</p>
              {actions}
            </>
          ) : (
            <div className="flex flex-col gap-2">
              {data.locations.map((location) => (
                <button
                  key={location.name}
                  type="button"
                  onClick={() => handleSelect(location)}
                  disabled={gbp.busy}
                  className={BTN_SECONDARY}
                >
                  {location.title}
                </button>
              ))}
            </div>
          )}
          {notices}
        </div>
      );
    }

    if (state === "connected") {
      return (
        <div className="space-y-3">
          <div className="rounded-lg border border-ui-border bg-ui-surface-muted px-3 py-2 text-[12px] text-ui-muted">
            {data.email && <div>{data.email}</div>}
            {data.location && <div className="font-medium text-ui-text">{data.location.title}</div>}
            <div>Last synced: {formatSynced(data.lastSyncedAt)}</div>
          </div>
          {data.apiState === "quota_zero" && (
            <div className="flex items-start gap-2 rounded-lg border border-ui-warn/30 bg-ui-warn-soft px-3 py-2 text-[12px] text-ui-warn-text">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" />
              <span className="min-w-0">Google has not approved API access for this project yet. Numbers will appear once it does.</span>
            </div>
          )}
          {data.apiState === "error" && data.lastError && (
            <div className="text-[12px] text-ui-danger-text">{data.lastError}</div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={handleSync} disabled={gbp.busy} className={BTN_SECONDARY}>
              Sync now
            </button>
            <button type="button" onClick={handleDisconnect} disabled={gbp.busy} className={BTN_GHOST}>
              Disconnect
            </button>
          </div>
          {notices}
        </div>
      );
    }

    // needs_reconnect
    return (
      <div className="space-y-3">
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-ui-warn/30 bg-ui-warn-soft px-3 py-2 text-[12px] text-ui-warn-text">
          <AlertTriangle size={12} className="mt-0.5 shrink-0" />
          <span className="min-w-0">{data.lastError ?? "Reconnect Google Business Profile."}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={CONNECT_URL} className={BTN_PRIMARY}>
            Reconnect
          </a>
          <button type="button" onClick={handleDisconnect} disabled={gbp.busy} className={BTN_GHOST}>
            Disconnect
          </button>
        </div>
        {notices}
      </div>
    );
  }

  return (
    <div className={`${CARD} p-5`}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <BrandIcon
            id="google-business"
            color="#4285f4"
            fallback="G"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[13px] font-bold text-white"
            size={15}
          />
          <div className="flex flex-wrap items-center gap-x-2 text-[13px] font-semibold text-ui-text">
            Google Business Profile
            {state === "connected" && <ConnectedChip />}
            {state === "needs_reconnect" && (
              <span className="flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
                <AlertTriangle size={10} /> Reconnect needed
              </span>
            )}
          </div>
        </div>
      </div>
      {renderBody()}
    </div>
  );
}
