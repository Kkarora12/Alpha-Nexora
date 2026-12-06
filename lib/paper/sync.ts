import type { PaperState } from "./types";

// ---------------------------------------------------------------------------
// Cross-device sync for the paper account.
//
// The account is one JSON document per user, stored with a version number.
// Writes use optimistic concurrency ("update ... where version = N"): if another
// device saved first, the write is rejected, we pull the newer copy, REPLAY the
// local changes that haven't been saved yet on top of it, and try again.
//
// That works because every local change is recorded as a pure transform
// (state -> state) -- the same pure engine functions used everywhere else -- so
// "place this order" can be re-applied to whatever the latest account looks like.
// If the replay no longer makes sense (e.g. another device already spent the
// margin) the engine simply rejects it, exactly as it would on a fresh order.
//
// This file has no browser or Supabase dependencies, so it is fully testable
// with an in-memory repository.
// ---------------------------------------------------------------------------

export type RemoteAccount = { state: unknown; version: number };
export type WriteResult = { ok: true; version: number } | { ok: false; reason: "conflict" | "error"; message?: string };

/** Storage backend for one user's account. `load`/`peekVersion` throw on network failure. */
export interface AccountRepo {
  load(): Promise<RemoteAccount | null>;
  peekVersion(): Promise<number | null>;
  /** Create the account row. Reports `conflict` if it already exists. */
  insert(state: PaperState): Promise<WriteResult>;
  /** Save only if the stored version still equals `expectedVersion`. */
  update(state: PaperState, expectedVersion: number): Promise<WriteResult>;
}

export type Transform = (state: PaperState) => PaperState;
export type SyncStatus = "syncing" | "synced" | "offline" | "error";

export type SyncIO = {
  getState(): PaperState;
  /** Replace the local account. `remote` = adopted as-is; `merge` = remote + our replayed changes. */
  setState(state: PaperState, reason: "remote" | "merge"): void;
  onStatus(status: SyncStatus, message?: string): void;
  /** Validate/normalise untrusted JSON from the server. */
  validate(raw: unknown): PaperState | null;
  /** Called once after connecting: did we adopt the server's account, or upload ours as the first cloud copy? */
  onConnected?(source: "remote" | "uploaded"): void;
};

export type SyncOptions = { debounceMs?: number; maxRetries?: number; retryMs?: number };

export class AccountSync {
  private version: number | null = null; // null = not yet connected to the remote row
  private pending: Transform[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private chain: Promise<void> = Promise.resolve();
  private disposed = false;
  private readonly debounceMs: number;
  private readonly maxRetries: number;
  private readonly retryMs: number;

  constructor(private repo: AccountRepo, private io: SyncIO, opts: SyncOptions = {}) {
    this.debounceMs = opts.debounceMs ?? 800;
    this.maxRetries = opts.maxRetries ?? 6;
    this.retryMs = opts.retryMs ?? 5000;
  }

  get remoteVersion() {
    return this.version;
  }
  get pendingCount() {
    return this.pending.length;
  }

  /** Connect (serialised with saves): adopt the server's account, or upload the local one as the first cloud copy. */
  connect(): Promise<void> {
    this.chain = this.chain.then(async () => void (await this.connectIfNeeded())).catch(() => undefined);
    return this.chain;
  }

  /**
   * Adopt the server's account if one exists, otherwise upload `local` as the user's
   * first cloud account. Returns the state the app should use.
   */
  private async start(local: PaperState): Promise<{ state: PaperState; source: "remote" | "uploaded" | "offline" }> {
    this.io.onStatus("syncing");
    const pendingAtStart = this.pending.length; // these are already part of `local`
    try {
      let remote = await this.repo.load();
      if (!remote) {
        const res = await this.repo.insert(local);
        if (res.ok) {
          this.version = res.version;
          this.pending.splice(0, pendingAtStart); // saved as part of the upload; replaying them later would duplicate them
          this.io.onStatus(this.pending.length ? "syncing" : "synced");
          if (this.pending.length) this.schedule(0);
          return { state: local, source: "uploaded" };
        }
        if (res.reason === "error") throw new Error(res.message ?? "insert failed");
        remote = await this.repo.load(); // another device created it first
        if (!remote) throw new Error("account row not readable");
      }
      const base = this.io.validate(remote.state);
      if (!base) {
        this.io.onStatus("error", "The saved cloud account is unreadable, so syncing is paused to protect it.");
        return { state: local, source: "offline" };
      }
      this.version = remote.version;
      // anything the user did while we were connecting must survive
      let state = base;
      for (const t of this.pending) state = t(state);
      this.io.onStatus(this.pending.length ? "syncing" : "synced");
      if (this.pending.length) this.schedule(0);
      return { state, source: "remote" };
    } catch (e) {
      this.io.onStatus("offline", e instanceof Error ? e.message : "offline");
      this.schedule(this.retryMs);
      return { state: local, source: "offline" };
    }
  }

  /** Record a local change; it is saved shortly (debounced) and replayed if another device wrote first. */
  record(transform: Transform) {
    if (this.disposed) return;
    this.pending.push(transform);
    this.schedule(this.debounceMs);
  }

  flush(): Promise<void> {
    this.chain = this.chain.then(() => this.doFlush()).catch(() => undefined);
    return this.chain;
  }

  /** Pull in changes made on another device (only when we have nothing unsaved). */
  poll(): Promise<void> {
    this.chain = this.chain.then(() => this.doPoll()).catch(() => undefined);
    return this.chain;
  }

  dispose() {
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
  }

  // ---- internals ----

  private schedule(ms: number) {
    if (this.disposed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }

  private async connectIfNeeded(): Promise<boolean> {
    if (this.version !== null) return true;
    const { state, source } = await this.start(this.io.getState());
    if (source === "offline") return false;
    if (source === "remote") this.io.setState(state, "merge");
    this.io.onConnected?.(source);
    return true;
  }

  private async doFlush() {
    if (this.disposed) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!(await this.connectIfNeeded())) return;

    let conflicts = 0;
    while (this.pending.length > 0 && !this.disposed) {
      const count = this.pending.length;
      const snapshot = this.io.getState();
      this.io.onStatus("syncing");

      const res = await this.repo.update(snapshot, this.version as number).catch((e): WriteResult => ({ ok: false, reason: "error", message: String(e) }));

      if (res.ok) {
        this.version = res.version;
        this.pending.splice(0, count); // only what was part of this save
        continue;
      }
      if (res.reason === "error") {
        this.io.onStatus("offline", res.message);
        this.schedule(this.retryMs);
        return;
      }

      // conflict: another device saved first -> pull, replay our unsaved changes on top, retry
      if (++conflicts > this.maxRetries) {
        this.io.onStatus("error", "Could not save because the account keeps changing on another device. Try again.");
        this.schedule(this.retryMs);
        return;
      }
      let remote: RemoteAccount | null;
      try {
        remote = await this.repo.load();
      } catch (e) {
        this.io.onStatus("offline", e instanceof Error ? e.message : "offline");
        this.schedule(this.retryMs);
        return;
      }
      if (!remote) {
        this.version = null; // the row vanished: reconnect (re-upload) on the next pass
        if (!(await this.connectIfNeeded())) return;
        continue;
      }
      const base = this.io.validate(remote.state);
      if (!base) {
        this.io.onStatus("error", "The saved cloud account is unreadable, so syncing is paused to protect it.");
        return;
      }
      let merged = base;
      for (const t of this.pending) merged = t(merged);
      this.version = remote.version;
      this.io.setState(merged, "merge");
    }
    if (!this.disposed) this.io.onStatus("synced");
  }

  private async doPoll() {
    if (this.disposed) return;
    if (this.version === null) return void (await this.doFlush());
    if (this.pending.length > 0) return; // unsaved local changes: the flush path reconciles them
    try {
      const v = await this.repo.peekVersion();
      if (v === null || v <= this.version) {
        this.io.onStatus("synced");
        return;
      }
      const remote = await this.repo.load();
      if (!remote || this.pending.length > 0) return; // changed under us; flush will reconcile
      const base = this.io.validate(remote.state);
      if (!base) return void this.io.onStatus("error", "The saved cloud account is unreadable.");
      this.version = remote.version;
      this.io.setState(base, "remote");
      this.io.onStatus("synced");
    } catch (e) {
      this.io.onStatus("offline", e instanceof Error ? e.message : "offline");
    }
  }
}
