import type { AccountRepo, WriteResult } from "@/lib/paper/sync";
import type { PaperState } from "@/lib/paper/types";

// An in-memory "Supabase": one shared row, per-device repo handles.
export class FakeServer {
  row: { state: PaperState; version: number } | null = null;
  updates = 0;
  clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
}
export class FakeRepo implements AccountRepo {
  failWrites = false;
  failReads = false;
  constructor(private server: FakeServer, private hook?: () => void) {}
  async load() {
    if (this.failReads) throw new Error("network down");
    return this.server.row ? { state: this.server.clone(this.server.row.state), version: this.server.row.version } : null;
  }
  async peekVersion() {
    if (this.failReads) throw new Error("network down");
    return this.server.row?.version ?? null;
  }
  async insert(state: PaperState): Promise<WriteResult> {
    if (this.failWrites) return { ok: false, reason: "error", message: "network down" };
    if (this.server.row) return { ok: false, reason: "conflict" };
    this.server.row = { state: this.server.clone(state), version: 1 };
    return { ok: true, version: 1 };
  }
  async update(state: PaperState, expected: number): Promise<WriteResult> {
    if (this.failWrites) return { ok: false, reason: "error", message: "network down" };
    this.hook?.();
    this.server.updates++;
    if (!this.server.row || this.server.row.version !== expected) return { ok: false, reason: "conflict" };
    this.server.row = { state: this.server.clone(state), version: expected + 1 };
    return { ok: true, version: expected + 1 };
  }
}

