import { describe, it, expect, vi, afterEach } from "vitest";
import { AccountSync, SyncStatus, Transform } from "@/lib/paper/sync";
import { FakeServer, FakeRepo } from "./fakes";
import { createInitialState, placeOrder, processOrders } from "@/lib/paper/engine";
import type { OrderInput, PaperState } from "@/lib/paper/types";

const NOW = Date.UTC(2026, 10, 23, 4, 30);

// ---- a "device": local state + its sync engine, wired the way the real store wires it ----
function device(server: FakeServer, initial = createInitialState(1_000_000), opts = { debounceMs: 10, retryMs: 10 }) {
  const repo = new FakeRepo(server);
  const d = {
    state: initial,
    statuses: [] as SyncStatus[],
    connected: [] as string[],
    repo,
    sync: null as unknown as AccountSync,
    act(t: Transform) {
      d.state = t(d.state);
      d.sync.record(t);
    },
  };
  d.sync = new AccountSync(
    repo,
    {
      getState: () => d.state,
      setState: (s) => void (d.state = s),
      onStatus: (s) => void d.statuses.push(s),
      validate: (raw) => (raw && typeof raw === "object" && "orders" in (raw as object) ? (raw as PaperState) : null),
      onConnected: (src) => void d.connected.push(src),
    },
    opts
  );
  return d;
}

const buy = (symbol: string, qty = 1, over: Partial<OrderInput> = {}): OrderInput => ({ symbol, name: symbol, side: "BUY", type: "MARKET", product: "MIS", qty, ...over });
// the same shape of transform the store records (errors leave state unchanged)
const placeT = (input: OrderInput, ltp: number): Transform => (s) => {
  const r = placeOrder(s, input, ltp, NOW, { [input.symbol]: ltp });
  return r.error ? s : r.state;
};
const tickT = (symbol: string, ltp: number): Transform => (s) => processOrders(s, { [symbol]: ltp }, NOW);

afterEach(() => vi.useRealTimers());

describe("connecting", () => {
  it("uploads the local account when the cloud has none", async () => {
    const server = new FakeServer();
    const a = device(server, placeOrder(createInitialState(), buy("RELIANCE"), 100, NOW, { RELIANCE: 100 }).state);
    await a.sync.connect();
    expect(a.connected).toEqual(["uploaded"]);
    expect(server.row!.version).toBe(1);
    expect(server.row!.state.orders).toHaveLength(1);
    expect(a.statuses.at(-1)).toBe("synced");
  });

  it("adopts the existing cloud account instead of overwriting it", async () => {
    const server = new FakeServer();
    const a = device(server);
    a.act(placeT(buy("TCS", 2), 50));
    await a.sync.connect();
    await a.sync.flush();

    const b = device(server); // brand-new device, empty local account
    await b.sync.connect();
    expect(b.connected).toEqual(["remote"]);
    expect(b.state.orders).toHaveLength(1);
    expect(b.state.positions[0]).toMatchObject({ symbol: "TCS", qty: 2 });
    expect(server.row!.state.orders).toHaveLength(1); // untouched
  });

  it("keeps what the user did while still connecting", async () => {
    const server = new FakeServer();
    const seed = device(server);
    seed.act(placeT(buy("TCS", 1), 50));
    await seed.sync.connect();
    await seed.sync.flush();

    const b = device(server);
    const connecting = b.sync.connect();
    b.act(placeT(buy("INFY", 1), 40)); // user acts before the connection finishes
    await connecting;
    await b.sync.flush();
    expect(b.state.orders.map((o) => o.symbol).sort()).toEqual(["INFY", "TCS"]);
    expect(server.row!.state.orders.map((o) => o.symbol).sort()).toEqual(["INFY", "TCS"]);
  });

  it("an invalid cloud account is never overwritten", async () => {
    const server = new FakeServer();
    server.row = { state: { garbage: true } as unknown as PaperState, version: 7 };
    const a = device(server);
    await a.sync.connect();
    a.act(placeT(buy("TCS"), 50));
    await a.sync.flush();
    expect(a.statuses).toContain("error");
    expect(server.row!.version).toBe(7);
    expect((server.row!.state as unknown as { garbage: boolean }).garbage).toBe(true);
  });
});

describe("saving", () => {
  it("saves a change and bumps the version", async () => {
    const server = new FakeServer();
    const a = device(server);
    await a.sync.connect();
    a.act(placeT(buy("TCS", 3), 50));
    await a.sync.flush();
    expect(server.row!.version).toBe(2);
    expect(server.row!.state.trades).toHaveLength(1);
    expect(a.sync.pendingCount).toBe(0);
  });

  it("coalesces a burst of changes into a single write (debounce)", async () => {
    vi.useFakeTimers();
    const server = new FakeServer();
    const a = device(server, createInitialState(), { debounceMs: 800, retryMs: 5000 });
    await a.sync.connect();
    const before = server.updates;
    for (let i = 0; i < 5; i++) a.act(placeT(buy("TCS", 1), 50));
    expect(server.updates).toBe(before); // nothing yet
    await vi.advanceTimersByTimeAsync(900);
    expect(server.updates).toBe(before + 1);
    expect(server.row!.state.orders).toHaveLength(5);
  });

  it("does nothing when there are no changes", async () => {
    const server = new FakeServer();
    const a = device(server);
    await a.sync.connect();
    const before = server.updates;
    await a.sync.flush();
    expect(server.updates).toBe(before);
  });
});

describe("two devices", () => {
  it("both devices' changes survive a simultaneous edit, with unique order ids", async () => {
    const server = new FakeServer();
    const a = device(server);
    const b = device(server);
    await a.sync.connect();
    await b.sync.connect();

    a.act(placeT(buy("TCS", 1), 50));
    b.act(placeT(buy("INFY", 1), 40)); // same starting version as A
    await a.sync.flush(); // A wins the race
    await b.sync.flush(); // B conflicts -> pulls A's order -> replays its own on top

    expect(server.row!.state.orders.map((o) => o.symbol).sort()).toEqual(["INFY", "TCS"]);
    expect(new Set(server.row!.state.orders.map((o) => o.id)).size).toBe(2);
    expect(new Set(server.row!.state.trades.map((t) => t.id)).size).toBe(2);
    expect(b.state).toEqual(server.row!.state);

    await a.sync.poll(); // A notices B's save
    expect(a.state).toEqual(server.row!.state);
    expect(a.state.positions).toHaveLength(2);
  });

  it("a replayed order is re-validated: if the other device used the funds, it is rejected, not double-spent", async () => {
    const server = new FakeServer();
    const start = createInitialState(10_000);
    const a = device(server, start);
    const b = device(server, start);
    await a.sync.connect();
    await b.sync.connect();

    const spendAll = (sym: string) => placeT(buy(sym, 100, { product: "CNC" }), 100); // ₹10,000 = all the cash
    a.act(spendAll("TCS"));
    b.act(spendAll("INFY"));
    await a.sync.flush();
    await b.sync.flush();

    const syms = server.row!.state.positions.filter((p) => p.qty > 0).map((p) => p.symbol);
    expect(syms).toEqual(["TCS"]); // B's purchase was refused on replay
    expect(server.row!.state.trades).toHaveLength(1);
  });

  it("price ticks are idempotent across devices (an order never fills twice)", async () => {
    const server = new FakeServer();
    const seed = device(server);
    seed.act(placeT(buy("TCS", 10, { type: "LIMIT", price: 95 }), 100)); // resting limit
    await seed.sync.connect();
    await seed.sync.flush();
    const b = device(server);
    await b.sync.connect();

    seed.act(tickT("TCS", 95)); // both devices see the price hit and fill it
    b.act(tickT("TCS", 95));
    await seed.sync.flush();
    await b.sync.flush();

    expect(server.row!.state.trades).toHaveLength(1);
    expect(server.row!.state.positions[0].qty).toBe(10);
  });

  it("changes already saved by the first upload are not replayed (no duplicates after a later conflict)", async () => {
    const server = new FakeServer();
    const a = device(server);
    a.act(placeT(buy("TCS", 1), 50)); // recorded BEFORE connecting
    await a.sync.connect(); // uploads state that already contains it
    expect(a.sync.pendingCount).toBe(0);

    const b = device(server);
    await b.sync.connect();
    b.act(placeT(buy("INFY", 1), 40));
    await b.sync.flush(); // bumps the version

    a.act(placeT(buy("SBIN", 1), 30));
    await a.sync.flush(); // conflict -> merge
    expect(server.row!.state.orders.map((o) => o.symbol).sort()).toEqual(["INFY", "SBIN", "TCS"]); // TCS exactly once
  });

  it("many interleaved writers all converge", async () => {
    const server = new FakeServer();
    const devs = [device(server), device(server), device(server)];
    for (const d of devs) await d.sync.connect();
    const syms = ["A1", "B1", "C1", "A2", "B2", "C2"];
    syms.forEach((s, i) => devs[i % 3].act(placeT(buy(s, 1), 10)));
    await Promise.all(devs.map((d) => d.sync.flush()));
    await Promise.all(devs.map((d) => d.sync.flush()));
    expect(server.row!.state.orders.map((o) => o.symbol).sort()).toEqual([...syms].sort());
    for (const d of devs) await d.sync.poll();
    for (const d of devs) expect(d.state.orders).toHaveLength(6);
  });
});

describe("polling", () => {
  it("adopts a newer cloud version when idle", async () => {
    const server = new FakeServer();
    const a = device(server);
    const b = device(server);
    await a.sync.connect();
    await b.sync.connect();
    a.act(placeT(buy("TCS", 4), 50));
    await a.sync.flush();
    await b.sync.poll();
    expect(b.state.positions[0]).toMatchObject({ symbol: "TCS", qty: 4 });
  });

  it("never clobbers unsaved local changes", async () => {
    const server = new FakeServer();
    const a = device(server);
    const b = device(server);
    await a.sync.connect();
    await b.sync.connect();
    a.act(placeT(buy("TCS", 1), 50));
    await a.sync.flush();
    b.act(placeT(buy("INFY", 1), 40)); // unsaved
    await b.sync.poll(); // must not replace local state
    expect(b.state.orders.map((o) => o.symbol)).toEqual(["INFY"]);
    await b.sync.flush();
    expect(server.row!.state.orders.map((o) => o.symbol).sort()).toEqual(["INFY", "TCS"]);
  });
});

describe("failures", () => {
  it("stays usable offline, keeps the changes queued, and saves them when the network returns", async () => {
    const server = new FakeServer();
    const a = device(server);
    await a.sync.connect();
    a.repo.failWrites = true;
    a.act(placeT(buy("TCS", 2), 50));
    await a.sync.flush();
    expect(a.statuses.at(-1)).toBe("offline");
    expect(a.sync.pendingCount).toBe(1);
    expect(a.state.orders).toHaveLength(1); // local state is intact
    expect(server.row!.state.orders).toHaveLength(0);

    a.repo.failWrites = false;
    await a.sync.flush();
    expect(a.statuses.at(-1)).toBe("synced");
    expect(server.row!.state.orders).toHaveLength(1);
  });

  it("connecting while offline falls back to local and connects later", async () => {
    const server = new FakeServer();
    const a = device(server);
    a.repo.failReads = true;
    await a.sync.connect();
    expect(a.statuses.at(-1)).toBe("offline");
    expect(a.sync.remoteVersion).toBeNull();

    a.act(placeT(buy("TCS", 1), 50));
    a.repo.failReads = false;
    await a.sync.flush(); // connects, then saves
    expect(server.row!.state.orders).toHaveLength(1);
    expect(a.statuses.at(-1)).toBe("synced");
  });

  it("gives up with an error (not an infinite loop) if the row never stops changing", async () => {
    const server = new FakeServer();
    const a = device(server);
    await a.sync.connect();
    // another "device" bumps the version before every one of A's writes
    (a.repo as unknown as { hook: () => void }).hook = () => {
      server.row = { state: server.row!.state, version: server.row!.version + 1 };
    };
    a.act(placeT(buy("TCS", 1), 50));
    await a.sync.flush();
    expect(a.statuses.at(-1)).toBe("error");
  });

  it("re-uploads if the cloud row was deleted", async () => {
    const server = new FakeServer();
    const a = device(server);
    await a.sync.connect();
    server.row = null;
    a.act(placeT(buy("TCS", 1), 50));
    await a.sync.flush();
    expect(server.row).not.toBeNull();
    expect(server.row!.state.orders).toHaveLength(1);
  });

  it("stops everything after dispose (sign-out)", async () => {
    vi.useFakeTimers();
    const server = new FakeServer();
    const a = device(server, createInitialState(), { debounceMs: 100, retryMs: 100 });
    await a.sync.connect();
    a.act(placeT(buy("TCS", 1), 50));
    a.sync.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    expect(server.row!.state.orders).toHaveLength(0);
    a.act(placeT(buy("INFY", 1), 40));
    expect(a.sync.pendingCount).toBe(1); // record() after dispose is ignored
  });
});
