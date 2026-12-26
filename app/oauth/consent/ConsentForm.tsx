"use client";

import { useState } from "react";
import { BTN_PRIMARY, BTN_SECONDARY, CARD } from "@/components/settings/ui";

type Decision = "approve" | "deny";

export default function ConsentForm({
  authorizationId,
  clientName,
  redirectHost,
}: {
  authorizationId: string;
  clientName: string;
  redirectHost: string;
}) {
  const [pending, setPending] = useState<Decision | null>(null);
  const [error, setError] = useState<string | null>(null);

  const decide = async (decision: Decision) => {
    setPending(decision);
    setError(null);
    try {
      const res = await fetch("/api/oauth/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ authorizationId, decision }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.redirectUrl) {
        setError(body?.error ?? "Something went wrong. Try again.");
        setPending(null);
        return;
      }
      window.location.assign(body.redirectUrl);
    } catch {
      setError("Could not reach Marlo. Check your connection and try again.");
      setPending(null);
    }
  };

  return (
    <section className={`${CARD} p-6`}>
      <h1 className="text-lg font-semibold text-ui-text">Connect {clientName} to Marlo?</h1>
      <p className="mt-2 text-[13px] leading-5 text-ui-muted">
        {clientName} will be able to:
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] leading-5 text-ui-text">
        <li>Look up your Marlo data: findings, search results, leads and audits.</li>
        <li>Run audits and generate drafts. These use your credits.</li>
        <li>
          Publishing is off. Sending email or opening pull requests will always wait for your approval in Marlo.
        </li>
      </ul>
      {redirectHost && (
        <p className="mt-4 text-[12px] text-ui-muted">
          You will be sent back to <span className="font-medium text-ui-text">{redirectHost}</span>.
        </p>
      )}
      <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button type="button" className={BTN_SECONDARY} disabled={pending !== null} onClick={() => decide("deny")}>
          {pending === "deny" ? "Denying..." : "Deny"}
        </button>
        <button type="button" className={BTN_PRIMARY} disabled={pending !== null} onClick={() => decide("approve")}>
          {pending === "approve" ? "Connecting..." : "Approve"}
        </button>
      </div>
      <p aria-live="polite" className="mt-3 min-h-5 text-[13px] text-red-600">
        {error}
      </p>
    </section>
  );
}
