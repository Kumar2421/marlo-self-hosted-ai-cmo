import test from "node:test";
import assert from "node:assert/strict";
import { buildResourceMetadata, resourceMetadataResponse, supabaseAuthIssuer } from "../lib/domain/mcp/resourceMetadata.ts";

const ORIGIN = "https://app.example.com";
const SUPABASE = "https://abcd.supabase.co";

test("metadata names the MCP resource and Supabase as the authorization server", () => {
  assert.deepEqual(buildResourceMetadata(ORIGIN, SUPABASE), {
    resource: "https://app.example.com/api/mcp",
    authorization_servers: ["https://abcd.supabase.co/auth/v1"],
    bearer_methods_supported: ["header"],
    resource_name: "Marlo",
  });
});

test("trailing slashes on the origin and the Supabase URL are trimmed", () => {
  const m = buildResourceMetadata("https://app.example.com///", "https://abcd.supabase.co/");
  assert.equal(m.resource, "https://app.example.com/api/mcp");
  assert.deepEqual(m.authorization_servers, ["https://abcd.supabase.co/auth/v1"]);
});

test("no resource_documentation key is added (there is no docs page)", () => {
  assert.equal("resource_documentation" in buildResourceMetadata(ORIGIN, SUPABASE), false);
});

test("supabaseAuthIssuer appends /auth/v1 once", () => {
  assert.equal(supabaseAuthIssuer("https://x.supabase.co/"), "https://x.supabase.co/auth/v1");
});

test("the response is JSON, 200, cacheable for 5 minutes", async () => {
  const res = resourceMetadataResponse(buildResourceMetadata(ORIGIN, SUPABASE));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "public, max-age=300");
  assert.match(res.headers.get("Content-Type") ?? "", /application\/json/);
  const body = (await res.json()) as { resource: string };
  assert.equal(body.resource, "https://app.example.com/api/mcp");
});
