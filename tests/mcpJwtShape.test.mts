import test from "node:test";
import assert from "node:assert/strict";
import { looksLikeJwt } from "../lib/domain/mcp/jwtShape.ts";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const good = `${b64({ alg: "ES256", kid: "k" })}.${b64({ sub: "u", exp: 1 })}.c2ln`;

test("a three-part token with JSON header and payload is accepted for verification", () => {
  assert.equal(looksLikeJwt(good), true);
});

test("the garbage that made getClaims throw is rejected up front", () => {
  for (const t of ["abc.def.ghi", "notajwt", "", "a.b", "a.b.c.d", "...", " ", "a b.c.d"]) assert.equal(looksLikeJwt(t), false, JSON.stringify(t));
});

test("header must name an algorithm and both JSON parts must be objects", () => {
  assert.equal(looksLikeJwt(`${b64({ kid: "k" })}.${b64({ sub: "u" })}.c2ln`), false);
  assert.equal(looksLikeJwt(`${b64([1])}.${b64({ sub: "u" })}.c2ln`), false);
  assert.equal(looksLikeJwt(`${b64({ alg: "ES256" })}.${b64("text")}.c2ln`), false);
});

test("an over-long token is rejected", () => {
  assert.equal(looksLikeJwt(`${b64({ alg: "ES256" })}.${"a".repeat(9000)}.c2ln`), false);
});

test("non-strings are rejected", () => {
  assert.equal(looksLikeJwt(undefined as never), false);
  assert.equal(looksLikeJwt(null as never), false);
});
