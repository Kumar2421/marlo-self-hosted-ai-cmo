import test from "node:test";
import assert from "node:assert/strict";
import { buildConnectCommands, formatConnectedDate, levelHelp, levelLabel } from "../lib/domain/mcp/connectInstructions.ts";

test("Claude Code command and custom connector address both use the server URL", () => {
  const url = "https://app.example.com/api/mcp";
  const c = buildConnectCommands(url);
  assert.equal(c.claudeCode, `claude mcp add --transport http marlo ${url}`);
  assert.equal(c.customConnectorUrl, url);
});

test("level labels and help are plain words for each level", () => {
  assert.equal(levelLabel("read"), "Read only");
  assert.equal(levelLabel("write"), "Read and draft");
  assert.equal(levelLabel("publish"), "Publish");
  assert.equal(levelHelp("read"), "Can look up your Marlo data. Cannot change anything or use credits.");
  assert.ok(levelHelp("write").includes("Uses your credits"));
  assert.ok(levelHelp("publish").includes("You still approve each one."));
});

test("connected date is formatted in UTC, and invalid input gives an empty string", () => {
  assert.equal(formatConnectedDate("2026-12-26T10:00:00Z"), "26 Dec 2026");
  assert.equal(formatConnectedDate("2026-01-05T23:59:59Z"), "5 Jan 2026");
  assert.equal(formatConnectedDate("2026-12-26T00:30:00+05:00"), "25 Dec 2026");
  assert.equal(formatConnectedDate("not a date"), "");
  assert.equal(formatConnectedDate(""), "");
});

import { parseSettingsResponse } from "../lib/domain/mcp/connections.ts";

test("parseSettingsResponse rejects payloads that are not the expected shape instead of crashing the page", () => {
  for (const raw of [null, undefined, "", 5, [], {}, { serverUrl: "x" }, { connections: "nope" }, { connections: {} }]) {
    assert.equal(parseSettingsResponse(raw), null, JSON.stringify(raw));
  }
});

test("parseSettingsResponse keeps valid connections and drops invalid ones", () => {
  const out = parseSettingsResponse({
    serverUrl: "https://app.example.com/api/mcp",
    connections: [
      { clientId: "a", clientName: "Claude", level: "write", connectedAt: "2026-12-26T00:00:00Z" },
      { clientId: "", clientName: "x", level: "write", connectedAt: "t" },
      { clientId: "b", clientName: 5, level: "read", connectedAt: "t" },
      { clientId: "c", clientName: "x", level: "admin", connectedAt: "t" },
      { clientId: "d", clientName: "x", level: "read" },
      null,
    ],
  });
  assert.deepEqual(out, {
    serverUrl: "https://app.example.com/api/mcp",
    connections: [
      { clientId: "a", clientName: "Claude", level: "write", connectedAt: "2026-12-26T00:00:00Z" },
      { clientId: "b", clientName: null, level: "read", connectedAt: "t" },
    ],
  });
});

test("parseSettingsResponse: a missing or empty serverUrl becomes null", () => {
  assert.equal(parseSettingsResponse({ connections: [] })?.serverUrl, null);
  assert.equal(parseSettingsResponse({ serverUrl: "", connections: [] })?.serverUrl, null);
});
