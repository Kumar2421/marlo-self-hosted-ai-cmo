import test from "node:test";
import assert from "node:assert/strict";
import { safeConsentNext } from "../lib/domain/mcp/safeNext.ts";

test("accepts the consent page with its authorization id", () => {
  assert.equal(safeConsentNext("/oauth/consent?authorization_id=abc"), "/oauth/consent?authorization_id=abc");
  assert.equal(safeConsentNext("/oauth/consent"), "/oauth/consent");
});

test("rejects other sites, protocol-relative and backslash tricks", () => {
  for (const v of ["https://evil.com", "//evil.com", "/\\evil", "/oauth/consent?next=//evil.com", "/oauth/consent\\x", "javascript:alert(1)"]) {
    assert.equal(safeConsentNext(v), null, v);
  }
});

test("rejects other paths, including look-alike prefixes", () => {
  for (const v of ["/dashboard", "/oauth/consentx", "/oauth/consent/evil", "oauth/consent", ""]) {
    assert.equal(safeConsentNext(v), null, v);
  }
});

test("rejects control characters", () => {
  for (const v of ["/oauth/consent?a=\n", "/oauth/consent?a=\t", "/oauth/consent\u0000", "/oauth/consent?a=\u007f"]) {
    assert.equal(safeConsentNext(v), null, JSON.stringify(v));
  }
});

test("rejects non-strings and values over 500 characters", () => {
  for (const v of [null, undefined, 42, ["/oauth/consent"], {}]) {
    assert.equal(safeConsentNext(v), null);
  }
  assert.equal(safeConsentNext("/oauth/consent?authorization_id=" + "a".repeat(500)), null);
  assert.ok(safeConsentNext("/oauth/consent?authorization_id=" + "a".repeat(400)) !== null);
});
