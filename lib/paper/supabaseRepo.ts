import type { SupabaseClient } from "@supabase/supabase-js";
import type { PaperState } from "./types";
import type { AccountRepo, WriteResult } from "./sync";

// ---------------------------------------------------------------------------
// Supabase implementation of AccountRepo: one row per user in
// `public.paper_accounts` (see supabase/schema.sql). Row-level security makes
// the database itself refuse any access to another user's row, so the browser
// can talk to it directly using the public anon key.
// ---------------------------------------------------------------------------

const TABLE = "paper_accounts";
const UNIQUE_VIOLATION = "23505"; // Postgres: row already exists

export function createSupabaseRepo(client: SupabaseClient, userId: string): AccountRepo {
  return {
    async load() {
      const { data, error } = await client.from(TABLE).select("state, version").eq("user_id", userId).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? { state: data.state, version: data.version as number } : null;
    },

    async peekVersion() {
      const { data, error } = await client.from(TABLE).select("version").eq("user_id", userId).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? (data.version as number) : null;
    },

    async insert(state: PaperState): Promise<WriteResult> {
      const { error } = await client.from(TABLE).insert({ user_id: userId, state, version: 1 });
      if (!error) return { ok: true, version: 1 };
      if (error.code === UNIQUE_VIOLATION) return { ok: false, reason: "conflict" };
      return { ok: false, reason: "error", message: error.message };
    },

    async update(state: PaperState, expectedVersion: number): Promise<WriteResult> {
      const nextVersion = expectedVersion + 1;
      // compare-and-set: only matches while nobody else has saved since we last read
      const { data, error } = await client
        .from(TABLE)
        .update({ state, version: nextVersion, updated_at: new Date().toISOString() })
        .eq("user_id", userId)
        .eq("version", expectedVersion)
        .select("version");
      if (error) return { ok: false, reason: "error", message: error.message };
      if (!data || data.length === 0) return { ok: false, reason: "conflict" };
      return { ok: true, version: nextVersion };
    },
  };
}
