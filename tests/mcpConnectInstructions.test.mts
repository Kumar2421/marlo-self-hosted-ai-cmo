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
