import { describe, it, expect, vi } from "vitest";
import { createSupabaseRepo } from "@/lib/paper/supabaseRepo";
import { createInitialState } from "@/lib/paper/engine";
import type { SupabaseClient } from "@supabase/supabase-js";

type Result = { data?: unknown; error?: { message: string; code?: string } | null };

/** A chainable stand-in for supabase-js's query builder that records every call. */
function fakeClient(result: Result) {
  const calls: [string, unknown[]][] = [];
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "insert", "update", "eq"]) {
    builder[m] = (...args: unknown[]) => {
      calls.push([m, args]);
      return builder;
    };
  }
  const settle = () => Promise.resolve({ data: null, error: null, ...result });
  builder.maybeSingle = () => { calls.push(["maybeSingle", []]); return settle(); };
  builder.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => settle().then(res, rej);
  const from = vi.fn((table: string) => { calls.push(["from", [table]]); return builder; });
  return { client: { from } as unknown as SupabaseClient, calls };
}
const has = (calls: [string, unknown[]][], name: string, ...args: unknown[]) =>
  calls.some(([n, a]) => n === name && args.every((x, i) => JSON.stringify(a[i]) === JSON.stringify(x)));

describe("supabase repo", () => {
  it("load: queries only the signed-in user's row", async () => {
    const { client, calls } = fakeClient({ data: { state: { x: 1 }, version: 4 } });
    expect(await createSupabaseRepo(client, "user-1").load()).toEqual({ state: { x: 1 }, version: 4 });
    expect(has(calls, "from", "paper_accounts")).toBe(true);
    expect(has(calls, "eq", "user_id", "user-1")).toBe(true);
  });

  it("load: returns null when there is no row, throws on a database error", async () => {
    expect(await createSupabaseRepo(fakeClient({ data: null }).client, "u").load()).toBeNull();
    await expect(createSupabaseRepo(fakeClient({ error: { message: "boom" } }).client, "u").load()).rejects.toThrow("boom");
  });

  it("peekVersion: version only", async () => {
    const { client, calls } = fakeClient({ data: { version: 9 } });
    expect(await createSupabaseRepo(client, "u").peekVersion()).toBe(9);
    expect(has(calls, "select", "version")).toBe(true);
  });

  it("insert: creates version 1 for this user; an existing row is a conflict, other errors are errors", async () => {
    const s = createInitialState();
    const ok = fakeClient({});
    expect(await createSupabaseRepo(ok.client, "u1").insert(s)).toEqual({ ok: true, version: 1 });
    expect(has(ok.calls, "insert", { user_id: "u1", state: s, version: 1 })).toBe(true);

    const dup = fakeClient({ error: { message: "duplicate key", code: "23505" } });
    expect(await createSupabaseRepo(dup.client, "u1").insert(s)).toEqual({ ok: false, reason: "conflict" });

    const bad = fakeClient({ error: { message: "network", code: "XX" } });
    expect(await createSupabaseRepo(bad.client, "u1").insert(s)).toMatchObject({ ok: false, reason: "error", message: "network" });
  });

  it("update: compare-and-set on user AND expected version", async () => {
    const s = createInitialState();
    const { client, calls } = fakeClient({ data: [{ version: 6 }] });
    expect(await createSupabaseRepo(client, "u1").update(s, 5)).toEqual({ ok: true, version: 6 });
    expect(has(calls, "eq", "user_id", "u1")).toBe(true);
    expect(has(calls, "eq", "version", 5)).toBe(true);
    const payload = calls.find(([n]) => n === "update")![1][0] as { version: number; state: unknown };
    expect(payload.version).toBe(6);
    expect(payload.state).toBe(s);
  });

  it("update: zero rows matched means someone else saved first (conflict)", async () => {
    const { client } = fakeClient({ data: [] });
    expect(await createSupabaseRepo(client, "u").update(createInitialState(), 5)).toEqual({ ok: false, reason: "conflict" });
  });

  it("update: database errors are reported, not thrown", async () => {
    const { client } = fakeClient({ error: { message: "rls denied" } });
    expect(await createSupabaseRepo(client, "u").update(createInitialState(), 5)).toMatchObject({ ok: false, reason: "error" });
  });
});
