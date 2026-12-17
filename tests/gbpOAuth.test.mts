import assert from "node:assert/strict";
import test from "node:test";
import { buildGbpAuthUrl, GBP_CALLBACK_PATH, grantedBusinessScope } from "../lib/domain/business/gbpOAuth.ts";
import { GBP_SCOPE } from "../lib/domain/business/gbpTypes.ts";

test("auth url asks only for Business Profile and email, offline, with consent and the state", () => {
  const url = new URL(buildGbpAuthUrl("client-id", "https://app.example.com" + GBP_CALLBACK_PATH, "state123"));
  assert.equal(url.origin + url.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(url.searchParams.get("client_id"), "client-id");
  assert.equal(url.searchParams.get("redirect_uri"), "https://app.example.com/api/auth/google-business/callback");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("scope"), `${GBP_SCOPE} https://www.googleapis.com/auth/userinfo.email`);
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.equal(url.searchParams.get("prompt"), "consent");
  assert.equal(url.searchParams.get("state"), "state123");
});

test("auth url does not request Gmail, Analytics or Search Console", () => {
  const scope = new URL(buildGbpAuthUrl("id", "https://x/cb", "s")).searchParams.get("scope") ?? "";
  assert.ok(!scope.includes("gmail"));
  assert.ok(!scope.includes("analytics"));
  assert.ok(!scope.includes("webmasters"));
});

test("a client id pasted with whitespace is trimmed", () => {
  assert.equal(new URL(buildGbpAuthUrl("  abc\n", "https://x/cb", "s")).searchParams.get("client_id"), "abc");
});

test("a missing client id is a plain error that does not name any secret", () => {
  assert.throws(() => buildGbpAuthUrl(undefined, "https://x/cb", "s"), /not configured/);
  assert.throws(() => buildGbpAuthUrl("   ", "https://x/cb", "s"), /not configured/);
});

test("grantedBusinessScope: yes only when Google reports the scope; unknown is not a yes", () => {
  assert.equal(grantedBusinessScope([GBP_SCOPE, "email"]), true);
  assert.equal(grantedBusinessScope(["email"]), false);
  assert.equal(grantedBusinessScope([]), false);
  assert.equal(grantedBusinessScope(null), false);
  assert.equal(grantedBusinessScope(undefined), false);
});
