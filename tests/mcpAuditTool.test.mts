import test from "node:test";
import assert from "node:assert/strict";
import { runAuditTool, AUDIT_MESSAGES, type AuditToolPorts } from "../lib/domain/mcp/auditTool.ts";
import type { CreditTicket } from "../lib/domain/credits/spend.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const PROJECT = "33333333-3333-4333-8333-333333333333";
const SITE = { name: "Mine", url: "https://mine.test" };

function ticket(over: Partial<CreditTicket> = {}): CreditTicket & { refundCalls: number } {
  const t = {
    eventId: "evt-1",
    credits: 5,
    free: false,
    refunded: false,
    refundCalls: 0,
    async refund() {
      if (t.refunded) return false;
      t.refunded = true;
      t.refundCalls += 1;
      return true;
    },
    ...over,
  };
  return t;
}

type Calls = string[];

function fakePorts(calls: Calls, over: Partial<AuditToolPorts> = {}, tk = ticket()): AuditToolPorts & { ticket: typeof tk } {
  return {
    ticket: tk,
    rateLimit: over.rateLimit ?? (async () => { calls.push("rateLimit"); return { allowed: true, retryAfterSec: 0 }; }),
    loadProject: over.loadProject ?? (async () => { calls.push("loadProject"); return SITE; }),
    spend: over.spend ?? (async () => { calls.push("spend"); return tk; }),
    run: over.run ?? (async () => { calls.push("run"); }),
    readSummary: over.readSummary ?? (async () => { calls.push("readSummary"); return { ok: true, text: JSON.stringify({ score: 82 }) }; }),
  };
}

test("on success the steps run in order: rate limit, project, spend, run, summary", async () => {
  const calls: Calls = [];
  await runAuditTool(USER, PROJECT, fakePorts(calls));
  assert.deepEqual(calls, ["rateLimit", "loadProject", "spend", "run", "readSummary"]);
});

test("a rate-limited user gets a retry message and neither the project nor credits are touched", async () => {
  const calls: Calls = [];
  const r = await runAuditTool(USER, PROJECT, fakePorts(calls, { rateLimit: async () => ({ allowed: false, retryAfterSec: 1800 }) }));
  assert.deepEqual(r, { ok: false, text: "Too many audits. Try again in 30 minutes." });
  assert.deepEqual(calls, []);
});

test("a missing project is refused before any credits are spent", async () => {
  const calls: Calls = [];
  const r = await runAuditTool(USER, PROJECT, fakePorts(calls, { loadProject: async () => null }));
  assert.deepEqual(r, { ok: false, text: AUDIT_MESSAGES.notFound });
  assert.equal(calls.includes("spend"), false);
  assert.equal(calls.includes("run"), false);
});

test("a project with no url is treated as not found", async () => {
  const calls: Calls = [];
  const r = await runAuditTool(USER, PROJECT, fakePorts(calls, { loadProject: async () => ({ name: "x", url: "" }) }));
  assert.equal(r.text, AUDIT_MESSAGES.notFound);
  assert.equal(calls.includes("spend"), false);
});

test("out of credits gives a friendly message and the audit never runs", async () => {
  const calls: Calls = [];
  const err = Object.assign(new Error("insufficient_credits"), { name: "InsufficientCreditsError" });
  const r = await runAuditTool(USER, PROJECT, fakePorts(calls, { spend: async () => { throw err; } }));
  assert.deepEqual(r, { ok: false, text: "Out of credits. Add credits in Marlo to run another audit." });
  assert.equal(calls.includes("run"), false);
});

test("a spend failure other than out-of-credits is generic and the audit never runs", async () => {
  const calls: Calls = [];
  const r = await runAuditTool(USER, PROJECT, fakePorts(calls, { spend: async () => { throw new Error("rpc spend_credits leaked secret=abc"); } }));
  assert.deepEqual(r, { ok: false, text: AUDIT_MESSAGES.generic });
  assert.equal(r.text.includes("secret"), false);
  assert.equal(calls.includes("run"), false);
});

test("a failed run refunds the ticket exactly once and returns fixed text with no error detail", async () => {
  const calls: Calls = [];
  const tk = ticket();
  const r = await runAuditTool(USER, PROJECT, fakePorts(calls, {
    run: async () => { calls.push("run"); throw new Error("upstream 500 db.internal password=hunter2"); },
  }, tk));
  assert.deepEqual(r, { ok: false, text: "The audit could not finish. You were not charged." });
  assert.equal(tk.refundCalls, 1);
  assert.equal(r.text.includes("hunter2"), false);
  assert.equal(calls.includes("readSummary"), false);
});

test("a success returns creditsCharged for a paid ticket and the summary", async () => {
  const tk = ticket({ credits: 5, free: false });
  const r = await runAuditTool(USER, PROJECT, fakePorts([], {}, tk));
  assert.equal(r.ok, true);
  assert.deepEqual(JSON.parse(r.text), { ran: true, creditsCharged: 5, summary: { score: 82 } });
  assert.equal(tk.refundCalls, 0);
});

test("a success on a free first audit reports 0 credits charged", async () => {
  const r = await runAuditTool(USER, PROJECT, fakePorts([], {}, ticket({ credits: 0, free: true })));
  assert.equal(r.ok, true);
  assert.equal(JSON.parse(r.text).creditsCharged, 0);
});

test("a summary that is not JSON is passed back as raw text", async () => {
  const r = await runAuditTool(USER, PROJECT, fakePorts([], { readSummary: async () => ({ ok: true, text: "plain summary" }) }));
  assert.deepEqual(JSON.parse(r.text).summary, "plain summary");
});

test("a failed summary read after a successful audit still reports the audit as run and charged", async () => {
  const tk = ticket({ credits: 5 });
  const r = await runAuditTool(USER, PROJECT, fakePorts([], { readSummary: async () => { throw new Error("boom"); } }, tk));
  assert.equal(r.ok, true);
  assert.deepEqual(JSON.parse(r.text), { ran: true, creditsCharged: 5, summary: null });
  assert.equal(tk.refundCalls, 0);
});

test("a throwing rate limiter never escapes and gives the generic text", async () => {
  const calls: Calls = [];
  const r = await runAuditTool(USER, PROJECT, fakePorts(calls, { rateLimit: async () => { throw new Error("store down"); } }));
  assert.deepEqual(r, { ok: false, text: AUDIT_MESSAGES.generic });
  assert.deepEqual(calls, []);
});
