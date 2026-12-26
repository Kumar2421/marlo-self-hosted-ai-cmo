import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseGrantStore } from "../lib/domain/mcp/grantStoreSupabase.ts";

type Row = { user_id: string; client_id: string; client_name: string | null; level: string; revoked_at: string | null; updated_at?: string };

/** Minimal fake of the Supabase query builder for the calls the grant store makes (one table, eq filters). */
function fakeDb(initial: Row[] = []) {
  const rows = initial.map((r) => ({ ...r }));
  const matches = (r: Row, filters: Record<string, unknown>) => Object.entries(filters).every(([k, v]) => r[k as keyof Row] === v);

  const db = {
    from(table: string) {
      assert.equal(table, "mcp_grants");
      return {
        select() {
          const filters: Record<string, unknown> = {};
          const builder = {
            eq(col: string, val: unknown) {
              filters[col] = val;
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
            select() {
              return {
                async single() {
                  const row = rows.find((r) => matches(r, filters));
                  if (row) Object.assign(row, patch);
                  return { data: row ?? null, error: row ? null : { message: "not found" } };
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
