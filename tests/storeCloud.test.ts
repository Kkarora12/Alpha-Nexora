import { describe, it, expect, vi, afterEach } from "vitest";
import { FakeServer, FakeRepo } from "./fakes";
import type { PaperState } from "@/lib/paper/types";

// Integration test of the REAL store: each "device" gets its own module instance and its own
// localStorage, and they share one fake cloud -- the closest we can get to two browsers.

type Store = typeof import("@/lib/paper/store").paperStore;
type Device = { store: Store; storage: Map<string, string>; repo: FakeRepo; use: () => void };

const mkInput = (symbol: string, qty = 1, extra = {}) => ({ symbol, name: symbol, side: "BUY" as const, type: "MARKET" as const, product: "MIS" as const, qty, ...extra });

function installGlobals(storage: Map<string, string>) {
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  });
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
}

async function makeDevice(server: FakeServer): Promise<Device> {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  const storage = new Map<string, string>();
  installGlobals(storage);
  const { paperStore } = await import("@/lib/paper/store");
  const dev: Device = { store: paperStore, storage, repo: new FakeRepo(server), use: () => installGlobals(storage) };
  dev.store.init();
  return dev;
}

const USER = { id: "user-1", email: "me@example.com" };
const snap = (d: Device) => d.store.getSnapshot();
const symbols = (s: PaperState) => s.orders.map((o) => o.symbol).sort();

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("store + cloud sync (two devices)", () => {
  it("starts signed out and local-only", async () => {
    vi.useFakeTimers();
    const d = await makeDevice(new FakeServer());
    expect(snap(d).cloud).toMatchObject({ configured: true, email: null, status: "signed-out", ready: true });
  });

  it("signing in uploads this device's existing account when the cloud is empty", async () => {
    vi.useFakeTimers();
    const server = new FakeServer();
    const a = await makeDevice(server);
    a.store.place(mkInput("TCS", 2), 100);
    await a.store.attachCloud(a.repo, USER);

    expect(server.row!.state.orders).toHaveLength(1);
    expect(snap(a).cloud).toMatchObject({ email: USER.email, status: "synced", ready: true });
    expect(snap(a).cloud.notice).toMatch(/uploaded/i);
  });

  it("a second device adopts the cloud account; its own local account is kept and returns on sign-out", async () => {
    vi.useFakeTimers();
    const server = new FakeServer();
    const a = await makeDevice(server);
    a.store.place(mkInput("TCS", 2), 100);
    await a.store.attachCloud(a.repo, USER);

    const b = await makeDevice(server);
    b.store.place(mkInput("INFY", 5), 50); // B had its own local practice account
    await b.store.attachCloud(b.repo, USER);

    expect(symbols(snap(b).state)).toEqual(["TCS"]); // the cloud account, not B's local one
    expect(snap(b).cloud.notice).toMatch(/untouched/i);
    expect(symbols(JSON.parse(b.storage.get("quantedge-paper-v1")!))).toEqual(["INFY"]); // local copy intact

    b.store.detachCloud();
    expect(symbols(snap(b).state)).toEqual(["INFY"]);
    expect(snap(b).cloud.status).toBe("signed-out");
  });

  it("changes made on one device show up on the other", async () => {
    vi.useFakeTimers();
    const server = new FakeServer();
    const a = await makeDevice(server);
    await a.store.attachCloud(a.repo, USER);
    const b = await makeDevice(server);
    await b.store.attachCloud(b.repo, USER);

    a.use();
    a.store.place(mkInput("TCS", 3), 100);
    await a.store.flushCloud();

    b.use();
    await b.store.refreshCloud();
    expect(snap(b).state.positions[0]).toMatchObject({ symbol: "TCS", qty: 3 });
  });

  it("simultaneous edits on both devices are merged, not lost", async () => {
    vi.useFakeTimers();
    const server = new FakeServer();
    const a = await makeDevice(server);
    await a.store.attachCloud(a.repo, USER);
    const b = await makeDevice(server);
    await b.store.attachCloud(b.repo, USER);

    a.use();
    a.store.place(mkInput("TCS"), 100);
    b.use();
    b.store.place(mkInput("INFY"), 50);

    a.use();
    await a.store.flushCloud();
    b.use();
    await b.store.flushCloud(); // conflicts, merges
    a.use();
    await a.store.refreshCloud();

    expect(symbols(server.row!.state)).toEqual(["INFY", "TCS"]);
    expect(symbols(snap(a).state)).toEqual(["INFY", "TCS"]);
    expect(symbols(snap(b).state)).toEqual(["INFY", "TCS"]);
    expect(new Set(snap(a).state.orders.map((o) => o.id)).size).toBe(2);
  });

  it("a price tick that changes nothing causes no save", async () => {
    vi.useFakeTimers();
    const server = new FakeServer();
    const a = await makeDevice(server);
    await a.store.attachCloud(a.repo, USER);
    a.store.place(mkInput("TCS", 1, { type: "LIMIT", price: 90 }), 100); // resting
    await a.store.flushCloud();
    const writes = server.updates;

    for (let i = 0; i < 5; i++) a.store.updateMarks({ TCS: { ltp: 99 - i * 0.05, changePct: 0 } });
    await a.store.flushCloud();
    expect(server.updates).toBe(writes);

    a.store.updateMarks({ TCS: { ltp: 90, changePct: 0 } }); // now it fills
    await a.store.flushCloud();
    expect(server.updates).toBe(writes + 1);
    expect(server.row!.state.trades).toHaveLength(1);
  });

  it("works offline and catches up", async () => {
    vi.useFakeTimers();
    const server = new FakeServer();
    const a = await makeDevice(server);
    await a.store.attachCloud(a.repo, USER);
    a.repo.failWrites = true;
    a.store.place(mkInput("TCS"), 100);
    await a.store.flushCloud();
    expect(snap(a).cloud.status).toBe("offline");
    expect(snap(a).state.orders).toHaveLength(1); // still usable
    expect(server.row!.state.orders).toHaveLength(0);

    a.repo.failWrites = false;
    await a.store.flushCloud();
    expect(snap(a).cloud.status).toBe("synced");
    expect(server.row!.state.orders).toHaveLength(1);
  });

  it("remembers the last user so their cached account shows immediately on reload", async () => {
    vi.useFakeTimers();
    const server = new FakeServer();
    const a = await makeDevice(server);
    a.store.place(mkInput("TCS"), 100);
    await a.store.attachCloud(a.repo, USER);
    a.store.place(mkInput("INFY"), 50);
    await a.store.flushCloud();

    // "reload": fresh module instance, same localStorage
    vi.resetModules();
    installGlobals(a.storage);
    const { paperStore } = await import("@/lib/paper/store");
    paperStore.init();
    const s = paperStore.getSnapshot();
    expect(symbols(s.state)).toEqual(["INFY", "TCS"]); // cached cloud account, not a blank/anonymous one
    expect(s.cloud).toMatchObject({ email: USER.email, ready: false }); // until the session is confirmed

    paperStore.detachCloud(); // session turned out to be gone
    expect(paperStore.getSnapshot().cloud.status).toBe("signed-out");
    expect(a.storage.has("quantedge-paper-last-user")).toBe(false);
  });

  it("a token refresh (same user) does not restart sync", async () => {
    vi.useFakeTimers();
    const server = new FakeServer();
    const a = await makeDevice(server);
    await a.store.attachCloud(a.repo, USER);
    a.store.place(mkInput("TCS"), 100);
    await a.store.attachCloud(new FakeRepo(server), USER); // e.g. TOKEN_REFRESHED
    expect(symbols(snap(a).state)).toEqual(["TCS"]);
    await a.store.flushCloud();
    expect(server.row!.state.orders).toHaveLength(1);
  });
});
