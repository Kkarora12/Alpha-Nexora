import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { indicatorSnapshot } from "@/lib/dashboard/indicators";
import { buildTradePlan } from "@/lib/dashboard/tradePlan";
import { makeCandles } from "./helpers";
import type { Candle } from "@/types";
import type { BreakoutAnalysis } from "@/lib/breakout/analyze";

const trending = (n: number, drift: number): Candle[] =>
  makeCandles(n).map((c, i) => {
    const base = 1000 + i * drift;
    return { ...c, open: base, close: base + drift * 0.6, high: base + Math.abs(drift) + 1, low: base - 1 };
  });

describe("indicatorSnapshot", () => {
  it("returns null without enough history", () => {
    expect(indicatorSnapshot(makeCandles(20), 1000, 6)).toBeNull();
  });
  it("reads an uptrend: price above EMA20 above EMA50, RSI high", () => {
    const c = trending(150, 3);
    const s = indicatorSnapshot(c, c.at(-1)!.close, 6)!;
    expect(s.trend).toBe("UP");
    expect(s.rsi!).toBeGreaterThan(60);
    expect(s.ema20!).toBeGreaterThan(s.ema50!);
    expect(s.atr!).toBeGreaterThan(0);
    expect(s.resistance!).toBeGreaterThanOrEqual(s.support!);
  });
  it("reads a downtrend", () => {
    const c = trending(150, -3);
    expect(indicatorSnapshot(c, c.at(-1)!.close, 6)!.trend).toBe("DOWN");
  });
  it("volume ratio compares the latest candle to the previous 20; null when there is no volume", () => {
    const c = makeCandles(60, { volume: 1000 });
    c[c.length - 1].volume = 3000;
    expect(indicatorSnapshot(c, undefined, 6)!.volumeRatio).toBeCloseTo(3, 5);
    expect(indicatorSnapshot(makeCandles(60, { volume: 0 }), undefined, 6)!.volumeRatio).toBeNull();
  });
  it("never returns NaN", () => {
    const s = indicatorSnapshot(makeCandles(80), undefined, 6)!;
    for (const v of Object.values(s)) if (typeof v === "number") expect(Number.isFinite(v)).toBe(true);
  });
});

describe("buildTradePlan", () => {
  const up = trending(150, 3);
  const px = up.at(-1)!.close;
  const bo = (over: Partial<BreakoutAnalysis["plan"]> = {}): BreakoutAnalysis => ({
    status: "PRE_BREAKOUT", direction: 1, level: px + 1, score: 70, distancePct: 0.2, factors: [], summary: "",
    signalId: "U1", signalTime: 0, setupTime: 0, signalAge: 0, expiresInCandles: 10, phase: "coiling",
    plan: { side: "BUY", entry: px + 1.2, stopLoss: px - 5, target: px + 12, riskReward: 2, ...over },
  });

  it("prefers the scan result so the chart matches the table", () => {
    const p = buildTradePlan({ candles: up, price: px, scan: { side: "BUY", entry: px, stopLoss: px - 10, target: px + 20, label: "Scan: RSI + MACD" }, breakout: bo() })!;
    expect(p.source).toBe("scan");
    expect(p.entry).toBe(Math.round(px * 100) / 100);
    expect(p.riskReward).toBe(2);
  });
  it("falls back to the breakout plan, then to an ATR trend plan", () => {
    expect(buildTradePlan({ candles: up, price: px, breakout: bo() })!.source).toBe("breakout");
    const t = buildTradePlan({ candles: up, price: px })!;
    expect(t.source).toBe("trend");
    expect(t.side).toBe("BUY");
    expect(t.stopLoss).toBeLessThan(t.entry);
    expect(t.target).toBeGreaterThan(t.entry);
    expect(t.riskReward).toBeCloseTo(1.67, 1);
  });
  it("a downtrend gets a SELL plan with the stop above and target below", () => {
    const d = trending(150, -3);
    const t = buildTradePlan({ candles: d, price: d.at(-1)!.close })!;
    expect(t.side).toBe("SELL");
    expect(t.stopLoss).toBeGreaterThan(t.entry);
    expect(t.target).toBeLessThan(t.entry);
  });
  it("gives no plan for a directionless stock with no setup", () => {
    const flat = makeCandles(120).map((c, i) => ({ ...c, open: 1000, close: 1000 + (i % 2 ? 1 : -1), high: 1002, low: 998 }));
    expect(buildTradePlan({ candles: flat, price: 1000 })).toBeNull();
  });
  it("rejects an inconsistent plan (stop on the wrong side) and falls through to the next source", () => {
    const bad = buildTradePlan({ candles: up, price: px, scan: { side: "BUY", entry: px, stopLoss: px + 5, target: px + 10, label: "bad" } })!;
    expect(bad.source).not.toBe("scan");
  });
});

describe("dashboard store", () => {
  let storage: Map<string, string>;
  beforeEach(() => {
    storage = new Map();
    vi.resetModules();
    vi.stubGlobal("localStorage", { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) });
  });
  afterEach(() => vi.unstubAllGlobals());
  const load = async () => {
    vi.resetModules(); // each call is a fresh "page load" with the same localStorage
    const { dashboardStore, MAX_PANELS } = await import("@/lib/dashboard/store");
    dashboardStore.init();
    return { store: dashboardStore, MAX_PANELS };
  };

  it("opens charts, de-duplicates by symbol and focuses an existing one", async () => {
    const { store } = await load();
    const a = store.add("TCS", "Tata Consultancy");
    store.add("INFY", "Infosys");
    expect(store.getSnapshot().panels).toHaveLength(2);
    expect(store.add("tcs", "Tata Consultancy")).toBe(a);
    expect(store.getSnapshot().panels).toHaveLength(2);
    expect(store.getSnapshot().focusId).toBe(a);
  });
  it("keeps at most MAX_PANELS, dropping the oldest", async () => {
    const { store, MAX_PANELS } = await load();
    for (let i = 0; i < MAX_PANELS + 2; i++) store.add(`S${i}`, `S${i}`);
    const p = store.getSnapshot().panels;
    expect(p).toHaveLength(MAX_PANELS);
    expect(p[0].symbol).toBe("S2");
  });
  it("updates and removes panels", async () => {
    const { store } = await load();
    const id = store.add("TCS", "TCS");
    store.update(id, { type: "line", interval: "1h" });
    expect(store.getSnapshot().panels[0]).toMatchObject({ type: "line", interval: "1h" });
    store.remove(id);
    expect(store.getSnapshot().panels).toHaveLength(0);
  });
  it("persists the layout across a reload and ignores corrupted / malicious data", async () => {
    let { store } = await load();
    const id = store.add("TCS", "TCS");
    store.update(id, { type: "line" });
    ({ store } = await load());
    expect(store.getSnapshot().panels[0]).toMatchObject({ symbol: "TCS", type: "line" });

    storage.set("quantedge-dashboard-v1", JSON.stringify({ panels: [{ symbol: "<script>" }, { symbol: "OK", interval: "9x", type: "weird" }, 5, null] }));
    ({ store } = await load());
    const p = store.getSnapshot().panels;
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ symbol: "OK", interval: "15m", type: "candles" });
    storage.set("quantedge-dashboard-v1", "{nope");
    ({ store } = await load());
    expect(store.getSnapshot().panels).toEqual([]);
  });
});
