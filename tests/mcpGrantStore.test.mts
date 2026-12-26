import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseGrantStore } from "../lib/domain/mcp/grantStoreSupabase.ts";

type Row = {
  user_id: string;
  client_id: string;
  client_name: string | null;
  level: string;
  revoked_at: string | null;
  updated_at?: string;
  created_at?: string;
};

/**
 * Minimal fake of the Supabase query builder for the calls the grant store makes (one table, eq and is-null filters).
 * A null filter value matches a null or missing column, like PostgREST's `.is(col, null)`.
 */
function fakeDb(initial: Row[] = []) {
  const rows = initial.map((r) => ({ ...r }));
  const matches = (r: Row, filters: Record<string, unknown>) =>
    Object.entries(filters).every(([k, v]) => (r[k as keyof Row] ?? null) === v);

  const db = {
    from(table: string) {
      assert.equal(table, "mcp_grants");
      return {
        select() {
          const filters: Record<string, unknown> = {};
          let order: "desc" | "asc" | null = null;
          let limit: number | null = null;
          const list = () => {
            let found = rows.filter((r) => matches(r, filters));
            if (order) {
              found = [...found].sort((a, b) => ((a.created_at ?? "") < (b.created_at ?? "") ? 1 : -1) * (order === "desc" ? 1 : -1));
            }
            return limit === null ? found : found.slice(0, limit);
          };
          const builder = {
            eq(col: string, val: unknown) {
              filters[col] = val;
              return builder;
            },
            is(col: string, val: unknown) {
              filters[col] = val;
              return builder;
            },
            order(_col: string, opts: { ascending: boolean }) {
              order = opts.ascending ? "asc" : "desc";
              return builder;
            },
            limit(n: number) {
              limit = n;
              return builder;
            },
            async maybeSingle() {
              const found = rows.filter((r) => matches(r, filters));
              return { data: found[0] ?? null, error: null };
            },
            async single() {
              const found = rows.filter((r) => matches(r, filters));
              return { data: found[0] ?? null, error: null };
            },
            then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
              return Promise.resolve({ data: list(), error: null }).then(resolve, reject);
            },
          };
          return builder;
        },
        update(patch: Partial<Row>) {
          const filters: Record<string, unknown> = {};
          const builder = {
            eq(col: string, val: unknown) {
              filters[col] = val;
              return builder;
            },
            is(col: string, val: unknown) {
              filters[col] = val;
              return builder;
            },
            select() {
              const apply = () => {
                const hit = rows.filter((r) => matches(r, filters));
                hit.forEach((r) => Object.assign(r, patch));
                return hit.map((r) => ({ client_id: r.client_id }));
              };
              return {
                async single() {
                  const row = rows.find((r) => matches(r, filters));
                  if (row) Object.assign(row, patch);
                  return { data: row ?? null, error: row ? null : { message: "not found" } };
                },
                then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) {
                  return Promise.resolve({ data: apply(), error: null }).then(resolve, reject);
                },
              };
            },
          };
          return builder;
        },
        upsert(values: Row, opts: { onConflict: string }) {
          assert.equal(opts.onConflict, "user_id,client_id");
          return {
            select() {
              return {
                async single() {
                  const existing = rows.find((r) => r.user_id === values.user_id && r.client_id === values.client_id);
                  if (existing) Object.assign(existing, values);
                  else rows.push({ ...values });
                  const row = rows.find((r) => r.user_id === values.user_id && r.client_id === values.client_id)!;
                  return { data: row, error: null };
                },
              };
            },
          };
        },
      };
    },
  };
  return { db: db as unknown as SupabaseClient, rows };
}

const USER = "11111111-1111-4111-8111-111111111111";
const OTHER_USER = "22222222-2222-4222-8222-222222222222";
const CLIENT = "client-a";

test("getGrant returns null when there is no row", async () => {
  const { db } = fakeDb();
  assert.equal(await createSupabaseGrantStore(db).getGrant(USER, CLIENT), null);
});

test("getGrant maps a revoked row and keeps revokedAt", async () => {
  const revokedAt = "2026-12-01T00:00:00.000Z";
  const { db } = fakeDb([{ user_id: USER, client_id: CLIENT, client_name: "A", level: "publish", revoked_at: revokedAt }]);
  const grant = await createSupabaseGrantStore(db).getGrant(USER, CLIENT);
  assert.deepEqual(grant, { userId: USER, clientId: CLIENT, level: "publish", revokedAt });
});

test("upsertGrant keeps an active level (publish stays publish) and refreshes the name", async () => {
  const { db, rows } = fakeDb([{ user_id: USER, client_id: CLIENT, client_name: "Old", level: "publish", revoked_at: null }]);
  const grant = await createSupabaseGrantStore(db).upsertGrant({ userId: USER, clientId: CLIENT, clientName: "New" });
  assert.equal(grant.level, "publish");
  assert.equal(grant.revokedAt, null);
  assert.equal(rows[0].client_name, "New");
});

test("upsertGrant revives a revoked row at write", async () => {
  const { db, rows } = fakeDb([{ user_id: USER, client_id: CLIENT, client_name: "A", level: "publish", revoked_at: "2026-12-01T00:00:00.000Z" }]);
  const grant = await createSupabaseGrantStore(db).upsertGrant({ userId: USER, clientId: CLIENT, clientName: "A" });
  assert.equal(grant.level, "write");
  assert.equal(grant.revokedAt, null);
  assert.equal(rows[0].revoked_at, null);
});

test("upsertGrant creates a new row at write and never takes a level from the input", async () => {
  const { db, rows } = fakeDb();
  const input = { userId: USER, clientId: CLIENT, clientName: "A", level: "publish" } as unknown as { userId: string; clientId: string; clientName: string | null };
  const grant = await createSupabaseGrantStore(db).upsertGrant(input);
  assert.equal(grant.level, "write");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].level, "write");
});

test("upsertGrant throws the Supabase message on a query error", async () => {
  const failing = {
    from: () => ({
      select: () => ({ eq() { return this; }, maybeSingle: async () => ({ data: null, error: { message: "boom" } }) }),
    }),
  } as unknown as SupabaseClient;
  await assert.rejects(createSupabaseGrantStore(failing).getGrant(USER, CLIENT), /boom/);
});

test("listConnections returns only this user's active rows, newest first, without revoked ones", async () => {
  const { db } = fakeDb([
    { user_id: USER, client_id: "old", client_name: "Old", level: "read", revoked_at: null, created_at: "2026-12-01T00:00:00.000Z" },
    { user_id: USER, client_id: "gone", client_name: "Gone", level: "write", revoked_at: "2026-12-02T00:00:00.000Z", created_at: "2026-12-03T00:00:00.000Z" },
    { user_id: USER, client_id: "new", client_name: null, level: "write", revoked_at: null, created_at: "2026-12-05T00:00:00.000Z" },
    { user_id: OTHER_USER, client_id: "theirs", client_name: "Theirs", level: "write", revoked_at: null, created_at: "2026-12-06T00:00:00.000Z" },
  ]);
  const list = await createSupabaseGrantStore(db).listConnections(USER);
  assert.deepEqual(list, [
    { clientId: "new", clientName: null, level: "write", connectedAt: "2026-12-05T00:00:00.000Z" },
    { clientId: "old", clientName: "Old", level: "read", connectedAt: "2026-12-01T00:00:00.000Z" },
  ]);
});

test("listConnections returns an empty list when the user has none", async () => {
  const { db } = fakeDb();
  assert.deepEqual(await createSupabaseGrantStore(db).listConnections(USER), []);
});

test("setLevel changes an active row and reports true", async () => {
  const { db, rows } = fakeDb([{ user_id: USER, client_id: CLIENT, client_name: "A", level: "write", revoked_at: null }]);
  assert.equal(await createSupabaseGrantStore(db).setLevel(USER, CLIENT, "read"), true);
  assert.equal(rows[0].level, "read");
  assert.ok(rows[0].updated_at);
});

test("setLevel returns false for a missing or revoked grant and leaves it alone", async () => {
  const { db, rows } = fakeDb([{ user_id: USER, client_id: CLIENT, client_name: "A", level: "write", revoked_at: "2026-12-01T00:00:00.000Z" }]);
  const store = createSupabaseGrantStore(db);
  assert.equal(await store.setLevel(USER, CLIENT, "read"), false);
  assert.equal(await store.setLevel(USER, "missing", "read"), false);
  assert.equal(rows[0].level, "write");
});

test("setLevel never changes another user's grant", async () => {
  const { db, rows } = fakeDb([{ user_id: OTHER_USER, client_id: CLIENT, client_name: "A", level: "write", revoked_at: null }]);
  assert.equal(await createSupabaseGrantStore(db).setLevel(USER, CLIENT, "read"), false);
  assert.equal(rows[0].level, "write");
});

test("revokeConnection sets revoked_at on an active row and reports true", async () => {
  const { db, rows } = fakeDb([{ user_id: USER, client_id: CLIENT, client_name: "A", level: "write", revoked_at: null }]);
  assert.equal(await createSupabaseGrantStore(db).revokeConnection(USER, CLIENT), true);
  assert.ok(rows[0].revoked_at);
  assert.ok(rows[0].updated_at);
});

test("revokeConnection returns false when there is nothing active to revoke", async () => {
  const { db, rows } = fakeDb([{ user_id: USER, client_id: CLIENT, client_name: "A", level: "write", revoked_at: "2026-12-01T00:00:00.000Z" }]);
  const store = createSupabaseGrantStore(db);
  assert.equal(await store.revokeConnection(USER, CLIENT), false);
  assert.equal(await store.revokeConnection(USER, "missing"), false);
  assert.equal(rows[0].revoked_at, "2026-12-01T00:00:00.000Z");
});

test("revokeConnection never revokes another user's grant", async () => {
  const { db, rows } = fakeDb([{ user_id: OTHER_USER, client_id: CLIENT, client_name: "A", level: "write", revoked_at: null }]);
  assert.equal(await createSupabaseGrantStore(db).revokeConnection(USER, CLIENT), false);
  assert.equal(rows[0].revoked_at, null);
});

test("listConnections, setLevel and revokeConnection throw the Supabase message on a query error", async () => {
  const failing = {
    from: () => {
      const chain: Record<string, unknown> = {};
      const self = () => chain;
      const failure = { data: null, error: { message: "boom" } };
      chain.select = self;
      chain.update = self;
      chain.eq = self;
      chain.is = self;
      chain.order = self;
      chain.limit = self;
      chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) => Promise.resolve(failure).then(resolve, reject);
      return chain;
    },
  } as unknown as SupabaseClient;
  const store = createSupabaseGrantStore(failing);
  await assert.rejects(store.listConnections(USER), /boom/);
  await assert.rejects(store.setLevel(USER, CLIENT, "read"), /boom/);
  await assert.rejects(store.revokeConnection(USER, CLIENT), /boom/);
});
