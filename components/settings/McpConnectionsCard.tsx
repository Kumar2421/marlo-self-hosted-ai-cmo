"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useMcpConnections } from "@/components/settings/useMcpConnections";
import { BTN_GHOST, BTN_PRIMARY, BTN_SECONDARY, CARD, FOCUS_RING } from "@/components/settings/ui";
import { buildConnectCommands, formatConnectedDate, levelHelp, levelLabel } from "@/lib/domain/mcp/connectInstructions";
import { isSettableLevel, SETTABLE_LEVELS, type McpConnection, type SettableLevel } from "@/lib/domain/mcp/connections";

/** Copies a value and shows "Copied" for 2 seconds. When the clipboard is unavailable, says so instead of failing silently. */
function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setFailed(false);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setFailed(true);
    }
  }

  return (
    <div className="flex shrink-0 items-center gap-2">
      <button type="button" onClick={copy} className={BTN_SECONDARY}>
        {copied ? "Copied" : "Copy"}
      </button>
      <span role="status" aria-live="polite" className="text-[12px] text-ui-muted">
        {failed ? "Could not copy. Select the text and copy it." : ""}
      </span>
    </div>
  );
}

function ConnectionRow({
  connection,
  busy,
  onLevel,
  onDisconnect,
}: {
  connection: McpConnection;
  busy: boolean;
  onLevel: (clientId: string, level: SettableLevel) => void;
  onDisconnect: (clientId: string) => void;
}) {
  const selectId = useId();
  const [confirming, setConfirming] = useState(false);
  const date = formatConnectedDate(connection.connectedAt);

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[13px] font-medium text-ui-text">{connection.clientName || "Unnamed assistant"}</div>
          {date && <div className="text-[12px] text-ui-muted">Connected {date}</div>}
        </div>
        {confirming ? (
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-ui-text">
            <span>Disconnect?</span>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                onDisconnect(connection.clientId);
              }}
              disabled={busy}
              className={BTN_PRIMARY}
            >
              Yes
            </button>
            <button type="button" onClick={() => setConfirming(false)} disabled={busy} className={BTN_GHOST}>
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            disabled={busy}
            className={`inline-flex min-h-9 items-center rounded-lg px-2.5 text-[13px] font-medium text-ui-danger-text transition-colors hover:bg-ui-danger-soft disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
          >
            Disconnect
          </button>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={selectId} className="text-[12px] font-medium text-ui-muted">
          Access level
        </label>
        <select
          id={selectId}
          value={connection.level}
          disabled={busy}
          onChange={(e) => {
            if (isSettableLevel(e.target.value)) onLevel(connection.clientId, e.target.value);
          }}
          className={`min-h-11 w-full rounded-lg border border-ui-border-strong bg-ui-surface px-3 py-2 text-[13px] text-ui-text disabled:opacity-50 sm:min-h-9 sm:w-64 ${FOCUS_RING}`}
        >
          {SETTABLE_LEVELS.map((level) => (
            <option key={level} value={level}>
              {levelLabel(level)}
            </option>
          ))}
          {!isSettableLevel(connection.level) && (
            <option value={connection.level} disabled>
              {levelLabel(connection.level)}
            </option>
          )}
        </select>
        <p className="text-[12px] leading-5 text-ui-muted">{levelHelp(connection.level)}</p>
      </div>
    </li>
  );
}

/** Settings → Integrations → AI assistants: the address to connect to, and the assistants already connected. */
export default function McpConnectionsCard() {
  const { data, isLoading, error, refetch, setLevel, disconnect, isSaving } = useMcpConnections();
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  async function changeLevel(clientId: string, level: SettableLevel) {
    setMessage(null);
    try {
      await setLevel(clientId, level);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error && err.message ? err.message : "Couldn't change the access level." });
    }
  }

  async function removeConnection(clientId: string) {
    setMessage(null);
    try {
      const { providerRevoked } = await disconnect(clientId);
      setMessage({
        tone: "ok",
        text: providerRevoked
          ? "Disconnected. It can no longer use Marlo."
          : "Disconnected in Marlo. It may ask to sign in again.",
      });
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error && err.message ? err.message : "Couldn't disconnect this assistant." });
    }
  }

  const commands = data?.serverUrl ? buildConnectCommands(data.serverUrl) : null;

  return (
    <div className={`${CARD} p-5`}>
      <h3 className="text-[13px] font-semibold text-ui-text">Connect an assistant</h3>
      <p className="mt-1 text-[13px] leading-5 text-ui-muted">
        Use Marlo from Claude, ChatGPT or Claude Code. Your assistant signs in to Marlo and asks before anything goes out.
      </p>

      {data &&
        (commands ? (
          <div className="mt-4 space-y-4">
            <div>
              <div className="text-[12px] font-medium text-ui-muted">Marlo address</div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-lg bg-ui-surface-muted px-3 py-2 font-mono text-[12px] text-ui-text">
                  {commands.customConnectorUrl}
                </code>
                <CopyButton value={commands.customConnectorUrl} />
              </div>
            </div>
            <div>
              <div className="text-[12px] font-medium text-ui-muted">Claude Code command</div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded-lg bg-ui-surface-muted px-3 py-2 font-mono text-[12px] text-ui-text">
                  {commands.claudeCode}
                </code>
                <CopyButton value={commands.claudeCode} />
              </div>
            </div>
            <p className="text-[12px] text-ui-muted">In Claude or ChatGPT: add a custom connector and paste the address.</p>
          </div>
        ) : (
          <p className="mt-4 text-[13px] text-ui-muted">
            Marlo&apos;s public address is not configured, so assistants cannot connect yet.
          </p>
        ))}

      <div className="mt-5 border-t border-ui-border pt-4">
        <h4 className="text-[13px] font-medium text-ui-text">Connected assistants</h4>

        {error ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-[13px] text-ui-danger-text">
            <span role="alert">Couldn&apos;t load your assistants.</span>
            <button type="button" onClick={() => refetch()} className={BTN_SECONDARY}>
              Retry
            </button>
          </div>
        ) : isLoading || !data ? (
          <div className="mt-3 space-y-2" aria-busy="true">
            <div className="h-12 animate-pulse rounded-lg bg-ui-surface-sunken" />
            <div className="h-12 animate-pulse rounded-lg bg-ui-surface-sunken" />
          </div>
        ) : data.connections.length === 0 ? (
          <p className="mt-3 text-[13px] text-ui-muted">No assistants connected yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-ui-border">
            {data.connections.map((connection) => (
              <ConnectionRow
                key={connection.clientId}
                connection={connection}
                busy={isSaving}
                onLevel={changeLevel}
                onDisconnect={removeConnection}
              />
            ))}
          </ul>
        )}
      </div>

      <p
        role="status"
        aria-live="polite"
        className={`mt-4 text-[12px] ${message?.tone === "error" ? "text-ui-danger-text" : "text-ui-success-text"}`}
      >
        {message?.text ?? ""}
      </p>
    </div>
  );
}
