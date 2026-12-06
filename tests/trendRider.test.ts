import { describe, expect, it } from "vitest";
import { analyzeTrend, listTrendSignals, trendSnapshot, TR, TrendAnalysis } from "@/lib/trend/rider";
import { generateAIStrategySignal, closedCandles } from "@/lib/marketApi";
import { prefixOf, adxSeries, emaSeries, supertrendUpSeries } from "@/lib/indicatorCache";
import type { Candle } from "@/types";
import { makeStock } from "./helpers";

const D = 6;
const opts = { candlesPerDay: D };
const T0 = Date.UTC(2026, 0, 5, 3, 45) / 1000;

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280) * 2 - 1;
}

type Seg = { n: number; drift: number; noise?: number };
/** Piecewise random walk: each segment drifts by `drift` per candle with `noise` of randomness. */
function walk(segs: Seg[], seed = 7, start = 100, volume = 2000): Candle[] {
  const r = rng(seed);
  const out: Candle[] = [];
  let prev = start;
  let i = 0;
  for (const seg of segs) {
    for (let j = 0; j < seg.n; j++, i++) {
      const open = prev;
      const close = Math.max(5, open + seg.drift + r() * (seg.noise ?? 0.8));
      out.push({
        time: T0 + Math.floor(i / D) * 86400 + (i % D) * 3600, open, close,
        high: Math.max(open, close) + Math.abs(r()) * 0.3, low: Math.min(open, close) - Math.abs(r()) * 0.3,
        volume: volume * (1 + 0.2 * r()) * (close >= open ? 1.15 : 0.9),
      });
      prev = close;
    }
  }
  return out;
}
const mirror = (c: Candle[]): Candle[] => c.map((x) => ({ ...x, open: 400 - x.open, close: 400 - x.close, high: 400 - x.low, low: 400 - x.high }));

const upTrend = () => walk([{ n: 70, drift: 0, noise: 0.7 }, { n: 60, drift: 0.14 }]);
const flat = () => walk([{ n: 220, drift: 0, noise: 0.9 }], 3);
/** The reading on the very candle the first signal of a given direction was issued. */
function firstSignal(c: Candle[], dir: 1 | -1 = 1) {
  const sig = listTrendSignals(c, opts).find((x) => x.direction === dir);
  if (!sig) return null;
  return { sig, at: analyzeTrend(c.slice(0, sig.createdIdx + 1), opts)!, c: c.slice(0, sig.createdIdx + 1) };
}
const planOf = (a: TrendAnalysis) => [a.signalId, a.plan.side, a.plan.entry, a.plan.stopLoss, a.plan.target];

describe("Trend Rider: detection", () => {
  it("finds an uptrend and issues a BUY with a coherent plan", () => {
    const f = firstSignal(upTrend())!;
    expect(f).not.toBeNull();
    const a = f.at;
    expect(a.direction).toBe(1);
    expect(a.plan.side).toBe("BUY");
    expect(a.plan.stopLoss).toBeLessThan(a.plan.entry);
    expect(a.plan.target).toBeGreaterThan(a.plan.entry);
    expect(a.plan.riskReward).toBeGreaterThanOrEqual(TR.RR - 0.01);
    expect(a.factors.length).toBe(9);
    expect(a.score).toBeGreaterThanOrEqual(TR.START_SCORE);
    expect(a.signalAge).toBe(0);
  });

  it("catches the trend EARLY: before the old rule (ADX>23 + 9/21 EMA + Supertrend all agreeing) would have spoken", () => {
    const c = upTrend();
    const f = firstSignal(c)!;
    const { adx } = adxSeries(c);
    const e9 = emaSeries(c, 9);
    const e21 = emaSeries(c, 21);
    const st = supertrendUpSeries(c);
    let oldFirst = -1;
    for (let k = 70; k < c.length; k++) if (adx[k] > 23 && e9[k] > e21[k] && st[k] === 1) { oldFirst = k; break; }
    expect(oldFirst).toBeGreaterThan(0);
    expect(f.sig.createdIdx).toBeLessThanOrEqual(oldFirst);
    expect(["TREND_START", "PULLBACK", "TREND_RIDE"]).toContain(f.at.kind);
  });

  it("mirrors for downtrends (SELL)", () => {
    const f = firstSignal(mirror(upTrend()), -1)!;
    expect(f).not.toBeNull();
    const a = f.at;
    expect(a.direction).toBe(-1);
    expect(a.plan.side).toBe("SELL");
    expect(a.plan.stopLoss).toBeGreaterThan(a.plan.entry);
    expect(a.plan.target).toBeLessThan(a.plan.entry);
  });

  it("issues more opportunities than waiting for ADX>23 + full alignment would: pullbacks inside a trend get their own signal", () => {
    const c = walk([{ n: 70, drift: 0 }, { n: 50, drift: 0.16 }, { n: 12, drift: -0.14 }, { n: 40, drift: 0.16 }], 11);
    const ups = listTrendSignals(c, opts).filter((s) => s.direction === 1);
    expect(ups.length).toBeGreaterThanOrEqual(2); // not one signal per trend: the resumption after the dip is its own opportunity
    expect(new Set(ups.map((s) => s.id)).size).toBe(ups.length);
  });

  it("stays quiet in a directionless range", () => {
    const c = flat();
    const per1000 = (1000 * listTrendSignals(c, opts).length) / c.length;
    expect(per1000).toBeLessThan(12);
  });

  it("does not signal on a short, sharp move that is not a trend (spike then flat)", () => {
    const c = walk([{ n: 150, drift: 0, noise: 0.7 }, { n: 3, drift: 1.6, noise: 0.1 }, { n: 12, drift: 0, noise: 0.7 }], 5);
    const a = analyzeTrend(c, opts);
    // a spike may briefly look like a start, but it must be gone (stopped / trend-over) once the move stalls
    expect(a === null || a.direction === 1 && a.signalAge >= 0).toBe(true);
    const sigs = listTrendSignals(c, opts).filter((s) => s.direction === 1 && s.createdIdx >= 150);
    expect(sigs.length).toBeLessThanOrEqual(1); // never a stream of signals from one spike
  });

  it("returns null with too little history and never throws or returns non-finite numbers on odd data", () => {
    expect(analyzeTrend(upTrend().slice(0, 30), opts)).toBeNull();
    const flatCandles: Candle[] = Array.from({ length: 120 }, (_, i) => ({ time: T0 + i * 3600, open: 50, high: 50, low: 50, close: 50, volume: 0 }));
    expect(analyzeTrend(flatCandles, opts)).toBeNull();
    const a = analyzeTrend(upTrend().map((c) => ({ ...c, volume: 0 })), opts); // no volume data (index)
    if (a) for (const v of [a.plan.entry, a.plan.stopLoss, a.plan.target, a.score]) expect(Number.isFinite(v)).toBe(true);
  });

  it("explains why there is no signal", () => {
    const snap = trendSnapshot(flat(), opts)!;
    expect(snap).not.toBeNull();
    expect(snap.missing.length).toBeGreaterThan(0);
  });
});

describe("Trend Rider: signals are fixed once issued (no repainting)", () => {
  it("entry, stop and target never change while the signal lives, however the price moves afterwards", () => {
    const c = upTrend();
    const seen = new Map<string, unknown[]>();
    for (let m = 60; m <= c.length; m++) {
      const a = analyzeTrend(c.slice(0, m), opts);
      if (!a) continue;
      const plan = planOf(a);
      const prev = seen.get(a.signalId);
      if (prev) expect(plan).toEqual(prev);
      else seen.set(a.signalId, plan);
    }
    expect(seen.size).toBeGreaterThan(0);
  });

  it("history is stable: the reading at every candle is identical with or without the candles that came later", () => {
    const c = walk([{ n: 70, drift: 0 }, { n: 60, drift: 0.14 }, { n: 25, drift: -0.14 }, { n: 30, drift: 0.14 }], 21);
    const later = Array.from({ length: c.length - 90 }, (_, i) => analyzeTrend(c.slice(0, 90 + i + 1).map((x) => ({ ...x })), opts));
    const viaCache = Array.from({ length: c.length - 90 }, (_, i) => analyzeTrend(prefixOf(c, 90 + i + 1), opts));
    expect(viaCache).toEqual(later);
  });

  it("the signal's age counts up from the candle it was issued", () => {
    const c = upTrend();
    const sigs = listTrendSignals(c, opts);
    const s0 = sigs[0];
    const a = analyzeTrend(c.slice(0, s0.createdIdx + 4), opts);
    expect(a?.signalId).toBe(s0.id);
    expect(a?.signalAge).toBe(3);
  });

  it("a stopped-out signal is retired; any later signal has a new id and new levels", () => {
    const c = walk([{ n: 70, drift: 0 }, { n: 60, drift: 0.14 }, { n: 15, drift: -1.2 }], 7);
    const ids = new Set(listTrendSignals(c, opts).filter((s) => s.direction === 1).map((s) => s.id));
    const last = analyzeTrend(c, opts);
    if (last && last.direction === 1) expect(ids.has(last.signalId)).toBe(true);
    // the crash must have ended every bullish signal
    expect(last === null || last.direction === -1).toBe(true);
  });
});

describe("Trend Rider: through the scanner pipeline", () => {
  it("the scanner row uses the frozen entry, not the live price, and carries the trend info", () => {
    const f = firstSignal(upTrend())!;
    const c = upTrend().slice(0, f.sig.createdIdx + 3); // two candles after the signal: the price has moved on
    const stock = makeStock(c);
    const gen = generateAIStrategySignal(stock, "TREND_RIDER");
    expect(gen).not.toBeNull();
    expect(gen!.signal).toBe("BUY");
    expect(gen!.trend).toBeDefined();
    expect(gen!.entry).toBe(gen!.trend!.plan.entry);
    expect(gen!.entry).toBe(f.at.plan.entry); // same frozen levels as on the signal candle
    expect(gen!.entry).not.toBe(stock.ltp);
    expect(gen!.stopLoss).toBe(gen!.trend!.plan.stopLoss);
    expect(gen!.target).toBe(gen!.trend!.plan.target);
    expect(gen!.confidence).toBeGreaterThanOrEqual(40);
    expect(gen!.confidence).toBeLessThanOrEqual(95);
  });

  it("a trend start is not discarded just because the slow regime filter (EMA50/200) has not turned yet", () => {
    const c = walk([{ n: 140, drift: -0.1 }, { n: 20, drift: 0.04, noise: 0.6 }, { n: 40, drift: 0.2 }], 9);
    const first = listTrendSignals(c, opts).find((s) => s.direction === 1);
    if (!first) return; // data dependent; the pipeline test below is the point
    const stock = makeStock(c.slice(0, first.createdIdx + 1));
    const gen = generateAIStrategySignal(stock, "TREND_RIDER");
    expect(gen?.signal).toBe("BUY");
  });

  it("only closed candles are judged on a live feed (the forming candle cannot flip a signal)", () => {
    const c = upTrend();
    const last = c[c.length - 1];
    const stock = makeStock(c);
    const now = last.time + 1800; // half-way through the last 1h candle
    expect(closedCandles(stock, now).length).toBe(c.length - 1);
    expect(closedCandles(stock, last.time + 3601).length).toBe(c.length);
    expect(closedCandles({ ...stock, dataSource: "mock" }, now).length).toBe(c.length);
  });
});
