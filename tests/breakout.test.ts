import { describe, it, expect } from "vitest";
import { analyzeBreakout, explainPreBreakout, BREAKOUT_LABELS, T, BreakoutAnalysis } from "@/lib/breakout/analyze";
import { preBreakoutFollowThrough } from "@/lib/breakout/followThrough";
import { rollingHighSeries, rollingLowSeries, cumVolumeSeries, prefixOf } from "@/lib/indicatorCache";
import type { Candle } from "@/types";

const D = 6; // 6 candles per "day" (hourly)
const T0 = Date.UTC(2026, 0, 5, 3, 45) / 1000;

/** Deterministic noise in [-1, 1]. */
function rng(seed = 7) {
  let s = seed;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280) * 2 - 1;
}

type Seg = { n: number; from: number; to: number; amp?: number; vol?: number };

/** Build a series from price segments (linear drift + noise), so the shape of every test is explicit. */
function build(segments: Seg[], seed = 7): Candle[] {
  const r = rng(seed);
  const out: Candle[] = [];
  let prev = segments[0].from;
  for (const seg of segments) {
    for (let i = 0; i < seg.n; i++) {
      const mid = seg.from + ((seg.to - seg.from) * (i + 1)) / seg.n;
      const amp = seg.amp ?? 0.4;
      const close = mid + r() * amp;
      const open = prev;
      const high = Math.max(open, close) + Math.abs(r()) * amp * 0.6;
      const low = Math.min(open, close) - Math.abs(r()) * amp * 0.6;
      const vol = (seg.vol ?? 1000) * (1 + r() * 0.1);
      out.push({ time: T0 + out.length * 3600, open, high, low, close, volume: vol });
      prev = close;
    }
  }
  return out;
}

const run = (c: Candle[], extra = {}) => analyzeBreakout(c, { candlesPerDay: D, lookbackDays: 10, ...extra });
const status = (a: BreakoutAnalysis | null) => a?.status ?? null;

/**
 * Textbook setup: advance to a peak at 120, pull back, rebound to re-test 120 (a double-top resistance),
 * then a small dip and a TIGHT coil just under 120 while volume builds.
 */
function coilFixture(): Candle[] {
  const cap = 120;
  const c = build([
    { n: 40, from: 100, to: 118.5, amp: 0.6 },
    { n: 20, from: 118.5, to: 113, amp: 0.8, vol: 1000 },
    { n: 14, from: 113, to: 119.2, amp: 0.4, vol: 1300 },
    { n: 8, from: 119.2, to: 118.8, amp: 0.2, vol: 1000 },
    { n: 12, from: 118.8, to: 119.5, amp: 0.12, vol: 1800 },
  ]);
  for (const x of c) {
    x.high = Math.min(x.high, cap - 0.08);
    x.close = Math.min(x.close, cap - 0.1);
    x.open = Math.min(x.open, cap - 0.1);
  }
  for (const i of [38, 73]) c[i].high = cap; // two separate tests of 120
  return c;
}
const coiling = coilFixture;

const retime = (c: Candle[]) => c.map((x, i) => ({ ...x, time: T0 + i * 3600 }));
const after = (segs: Seg[]) => retime([...coilFixture(), ...build(segs, 5)]);

describe("rolling window caches", () => {
  const c = build([{ n: 60, from: 100, to: 110, amp: 2 }]);
  it("rolling high/low match a brute-force scan (including the clamped start)", () => {
    const rh = rollingHighSeries(c, 10);
    const rl = rollingLowSeries(c, 10);
    for (let i = 0; i < c.length; i++) {
      const slice = c.slice(Math.max(0, i - 9), i + 1);
      expect(rh[i]).toBe(Math.max(...slice.map((x) => x.high)));
      expect(rl[i]).toBe(Math.min(...slice.map((x) => x.low)));
    }
  });
  it("cumulative volume differences give any window's total", () => {
    const cv = cumVolumeSeries(c);
    const sum = c.slice(20, 31).reduce((s, x) => s + x.volume, 0);
    expect(cv[30] - cv[19]).toBeCloseTo(sum, 6);
  });
});

describe("pre-breakout", () => {
  it("flags a stock coiling under resistance with volume building", () => {
    const a = run(coiling());
    expect(status(a)).toBe("PRE_BREAKOUT");
    expect(a!.direction).toBe(1);
    expect(a!.level).toBe(120);
    expect(a!.distancePct).toBeGreaterThan(0);
    expect(a!.distancePct).toBeLessThan(2);
    expect(a!.score).toBeGreaterThanOrEqual(T.MIN_SCORE);
    expect(a!.factors.map((f) => f.key)).toEqual(["proximity", "consolidation", "volume", "momentum", "structure"]);
    expect(a!.summary).toMatch(/Watch for a close above/);
  });

  it("builds a sensible buy plan: entry just through the level, stop under the base, target beyond", () => {
    const a = run(coiling())!;
    expect(a.plan.side).toBe("BUY");
    expect(a.plan.entry).toBeGreaterThan(a.level);
    expect(a.plan.stopLoss).toBeLessThan(a.level);
    expect(a.plan.stopLoss).toBeLessThan(a.plan.entry);
    expect(a.plan.target).toBeGreaterThan(a.plan.entry);
    expect(a.plan.riskReward).toBeGreaterThanOrEqual(T.MIN_REWARD_RISK - 0.01);
  });

  it("does NOT flag a stock that is far below its resistance", () => {
    const c = build([{ n: 40, from: 100, to: 118, amp: 0.6 }, { n: 42, from: 118, to: 108, amp: 0.5, vol: 1200 }]);
    expect(run(c)).toBeNull();
  });

  it("does NOT flag a stock sitting in the middle of a flat range with no volume build-up", () => {
    const c = build([{ n: 40, from: 100, to: 118, amp: 0.6 }, { n: 42, from: 118, to: 112, amp: 1.2, vol: 900 }]);
    expect(status(run(c))).toBeNull();
  });

  it("needs supporting evidence: the same shape with volume drying up scores lower or is rejected", () => {
    const weak = coilFixture().map((x, i) => (i >= 74 ? { ...x, volume: 300 } : x));
    const a = run(weak);
    if (a) expect(a.score).toBeLessThan(run(coilFixture())!.score);
  });

  it("explains a rejection instead of just returning null", () => {
    const weak = coilFixture().map((x, i) => (i >= 74 ? { ...x, volume: 300 } : x));
    const e = explainPreBreakout(weak, { candlesPerDay: D, lookbackDays: 10 })!;
    expect(e.factors.length).toBeGreaterThanOrEqual(4);
    expect(e.factors.every((f) => f.detail.length > 5)).toBe(true);
  });

  it("returns null when there is not enough history", () => {
    expect(run(coiling().slice(0, 30))).toBeNull();
  });
});

// A realistic breakout: a decisive close through 120 on ~3x volume, then (optionally) a few candles holding above it.
const brk = (to = 120.9, tail: Seg[] = [{ n: 3, from: 120.9, to: 121.2, amp: 0.1, vol: 1800 }], vol = 3600) =>
  after([{ n: 1, from: 119.5, to, amp: 0.05, vol }, ...tail]);

describe("breakout confirmed", () => {
  it("a close above resistance on expanded volume that holds is CONFIRMED", () => {
    const a = run(brk())!;
    expect(a.status).toBe("BREAKOUT_CONFIRMED");
    expect(a.phase).toBe("confirmed");
    expect(a.direction).toBe(1);
    expect(a.level).toBe(120);
    expect(a.volumeRatio!).toBeGreaterThanOrEqual(T.CONFIRM_VOLUME);
    expect(a.ageCandles).toBe(3);
    expect(a.plan.side).toBe("BUY");
    expect(a.plan.stopLoss).toBeLessThan(a.plan.entry);
    expect(a.plan.target).toBeGreaterThan(a.plan.entry);
    expect(a.plan.riskReward).toBeGreaterThanOrEqual(T.MIN_REWARD_RISK - 0.01);
    expect(a.plan.riskReward).toBeLessThanOrEqual(T.MAX_REWARD_RISK + 0.01);
    expect(a.factors.find((f) => f.key === "hold")!.passed).toBe(true);
  });

  it("the recommended entry is the breakout trigger just through the level, NOT the current price", () => {
    const a = run(brk())!;
    const last = brk().at(-1)!.close;
    expect(a.plan.entryType).toBe("STOP");
    expect(a.plan.entry).toBeGreaterThan(a.level);
    expect(a.plan.entry - a.level).toBeLessThan(0.5);
    expect(Math.abs(a.plan.entry - last)).toBeGreaterThan(0.3); // the latest close is well beyond the trigger
    expect(a.plan.entryZone!.low).toBe(a.level);
    expect(a.plan.liveRiskReward).toBeDefined();
  });

  it("a break that has not yet proved it can hold is Pre-Breakout (triggered), not Confirmed", () => {
    const a = run(brk(120.9, []))!;
    expect(a.status).toBe("PRE_BREAKOUT");
    expect(a.phase).toBe("triggered");
    expect(a.summary).toMatch(/hold/i);
    expect(a.plan.entry).toBeGreaterThan(a.level); // the plan is already fixed
  });

  it("a decisive break (big volume, strong close, momentum, not over-extended) is confirmed on the breakout candle", () => {
    const a = run(brk(120.4, [], 4200))!;
    expect(a.status).toBe("BREAKOUT_CONFIRMED");
    expect(a.ageCandles).toBe(0);
    expect(a.factors.find((f) => f.key === "hold")!.detail).toMatch(/decisive/i);
    expect(a.plan.entry - a.plan.stopLoss).toBeGreaterThan(0);
  });

  it("an over-extended break candle (vertical spike) must still hold before it is confirmed", () => {
    expect(status(run(brk(123, [])))).toBe("PRE_BREAKOUT");
  });

  it("crossing the level WITHOUT volume is not signalled as a confirmed breakout", () => {
    expect(status(run(after([{ n: 1, from: 119.5, to: 122.6, amp: 0.05, vol: 900 }, { n: 3, from: 122.6, to: 123.4, amp: 0.15, vol: 900 }])))).toBeNull();
  });

  it("volume that only shows up on the hold candle still confirms (peak of the break and hold candles)", () => {
    const a = run(brk(120.9, [{ n: 1, from: 120.9, to: 121.1, amp: 0.05, vol: 1900 }, { n: 1, from: 121.1, to: 121.2, amp: 0.05, vol: 1000 }], 1450));
    expect(status(a)).toBe("BREAKOUT_CONFIRMED");
  });

  it("a completed trade (target reached after confirmation) leaves the board: the old signal is retired, never recycled", () => {
    const orig = run(brk())!;
    const a = run(brk(120.9, [{ n: 1, from: 120.9, to: 121.1, amp: 0.05, vol: 1800 }, { n: 6, from: 121.1, to: 126, amp: 0.1, vol: 1800 }]));
    // whatever shows now (if anything) is a NEW signal with its own levels -- not the completed one
    if (a) expect(a.signalId).not.toBe(orig.signalId);
  });
});

describe("breakout failed", () => {
  const rejected = () => brk(120.9, [{ n: 1, from: 120.9, to: 121, amp: 0.05, vol: 1700 }, { n: 3, from: 121, to: 117.8, amp: 0.2, vol: 1700 }]);

  it("closing back under the level after breaking it is FAILED", () => {
    const a = run(rejected())!;
    expect(a.status).toBe("BREAKOUT_FAILED");
    expect(a.phase).toBe("failed");
    expect(a.plan.side).toBe("SELL"); // the reference plan is the reverse trade
    expect(a.plan.entryType).toBe("REVERSE");
    expect(a.plan.stopLoss).toBeGreaterThan(a.plan.entry);
    expect(a.plan.target).toBeLessThan(a.plan.entry);
    expect(a.summary).toMatch(/failed/i);
  });

  it("a break that falls back before it ever held is also a failed breakout (when it was credible)", () => {
    const a = run(brk(120.9, [{ n: 3, from: 120.9, to: 118.0, amp: 0.2, vol: 1700 }]))!;
    expect(a.status).toBe("BREAKOUT_FAILED");
  });

  it("a weak poke above the level (no volume, weak close) that then falls back is noise, not a failed breakout", () => {
    const noise = after([{ n: 1, from: 119.5, to: 120.4, amp: 0.3, vol: 800 }, { n: 3, from: 120.4, to: 117.8, amp: 0.2, vol: 800 }]);
    expect(status(run(noise))).not.toBe("BREAKOUT_FAILED");
  });

  it("a pull-back that stays inside the tolerance is not a failure", () => {
    const a = run(brk(120.9, [{ n: 1, from: 120.9, to: 121.1, amp: 0.05, vol: 1800 }, { n: 2, from: 121.1, to: 120.5, amp: 0.1, vol: 1500 }]));
    expect(status(a)).toBe("BREAKOUT_CONFIRMED");
  });

  it("old events expire out of the watch window", () => {
    const old = after([
      { n: 1, from: 119.5, to: 120.9, amp: 0.05, vol: 3600 },
      { n: 4, from: 120.9, to: 117.8, amp: 0.2, vol: 1700 },
      { n: 30, from: 117.8, to: 112, amp: 0.6, vol: 1000 }, // many days later
    ]);
    expect(status(run(old))).not.toBe("BREAKOUT_FAILED");
  });
});

describe("signals are fixed once issued (no repainting, no drifting trade levels)", () => {
  const tradePlan = (a: BreakoutAnalysis) => [a.signalId, a.plan.entry, a.plan.stopLoss, a.plan.target, a.plan.side, a.level];

  it("entry, stop and target do not move while the signal lives: coil -> trigger -> confirmed", () => {
    const full = brk(120.9, [{ n: 3, from: 120.9, to: 121.2, amp: 0.1, vol: 1800 }]);
    const seen = new Map<string, number[]>();
    const statuses: string[] = [];
    for (let m = 91; m <= full.length; m++) {
      const a = run(full.slice(0, m));
      if (!a) continue;
      statuses.push(`${a.status}/${a.phase}`);
      const plan = tradePlan(a).slice(1) as number[];
      const prev = seen.get(a.signalId);
      if (prev) expect(plan).toEqual(prev);
      else seen.set(a.signalId, plan);
    }
    expect(seen.size).toBe(1); // ONE signal from the coil right through to confirmation
    expect(statuses[0]).toBe("PRE_BREAKOUT/coiling");
    expect(statuses.at(-1)).toBe("BREAKOUT_CONFIRMED/confirmed");
  });

  it("the live price moving around never changes a signal's levels", () => {
    const a = run(brk())!;
    const wiggle = brk().map((c, i, arr) => (i === arr.length - 1 ? { ...c, close: c.close + 0.15, high: c.high + 0.15 } : c));
    const b = run(wiggle)!;
    expect(b.signalId).toBe(a.signalId);
    expect(tradePlan(b)).toEqual(tradePlan(a));
  });

  it("history never repaints: the reading at every past candle is identical whether or not later candles exist", () => {
    const full = retime([...brk(), ...build([{ n: 12, from: 121.2, to: 118.5, amp: 0.3, vol: 1500 }], 9)]);
    const asOf = (m: number) => run(full.slice(0, m));
    // compute everything once from the full history ...
    const once = Array.from({ length: full.length - 70 }, (_, i) => asOf(70 + i + 1));
    // ... and again from independent copies built later: must match element by element
    const again = Array.from({ length: full.length - 70 }, (_, i) => run(full.slice(0, 70 + i + 1).map((c) => ({ ...c }))));
    expect(again).toEqual(once);
    // and the cached prefix view used by the scanner/backtester agrees with an independent run
    for (const m of [93, 95, 98, 104]) expect(run(prefixOf(full, m))).toEqual(asOf(m));
  });

  it("a failed signal keeps the same reverse plan on every later scan", () => {
    const a = run(brk(120.9, [{ n: 1, from: 120.9, to: 121, amp: 0.05, vol: 1700 }, { n: 3, from: 121, to: 117.8, amp: 0.2, vol: 1700 }]))!;
    expect(a.status).toBe("BREAKOUT_FAILED");
    const later = run(retime([...brk(120.9, [{ n: 1, from: 120.9, to: 121, amp: 0.05, vol: 1700 }, { n: 3, from: 121, to: 117.8, amp: 0.2, vol: 1700 }]), ...build([{ n: 2, from: 117.8, to: 117.5, amp: 0.1, vol: 1000 }], 4)]))!;
    expect(later.signalId).toBe(a.signalId);
    expect(later.plan).toMatchObject({ entry: a.plan.entry, stopLoss: a.plan.stopLoss, target: a.plan.target });
  });

  it("signal metadata: signalTime is when the status was assigned, setupTime when the levels froze", () => {
    const full = brk();
    const a = run(full)!;
    expect(a.setupTime).toBeLessThan(a.signalTime);
    expect(a.signalTime).toBeLessThanOrEqual(full.at(-1)!.time);
    expect(a.signalAge).toBe((full.at(-1)!.time - a.signalTime) / 3600);
  });
});

describe("stricter classification", () => {
  it("does not call a steady decline a coil under support (a moving extreme is not a level)", () => {
    const falling = build([{ n: 160, from: 150, to: 100, amp: 0.2 }]);
    expect(status(run(falling))).toBeNull();
  });

  it("a break on a candle that closes weakly (upper-wick rejection) is not credible", () => {
    const c = brk(120.9, []);
    const k = c.length - 1;
    c[k] = { ...c[k], high: c[k].close + 2.5 }; // long upper wick: close in the lower part of the range
    expect(status(run(c))).not.toBe("BREAKOUT_CONFIRMED");
  });

  it("a coil whose lows are sagging is not a pre-breakout", () => {
    const c = coilFixture().map((x, i) => (i >= 82 ? { ...x, low: x.low - (i - 82) * 0.12 } : x));
    const e = explainPreBreakout(c, { candlesPerDay: D, lookbackDays: 10 });
    expect(e === null || e.analysis === null || e.factors.find((f) => f.key === "consolidation")!.detail.includes("holding up")).toBe(true);
  });
});

describe("downside (support breakdown) mirrors the upside", () => {
  const mirror = (c: Candle[]): Candle[] => c.map((x) => ({ ...x, open: 400 - x.open, close: 400 - x.close, high: 400 - x.low, low: 400 - x.high }));

  it("a mirrored coil under support is a downside PRE_BREAKOUT", () => {
    const a = run(mirror(coiling()))!;
    expect(a.status).toBe("PRE_BREAKOUT");
    expect(a.direction).toBe(-1);
    expect(a.plan.side).toBe("SELL");
    expect(a.plan.stopLoss).toBeGreaterThan(a.plan.entry);
    expect(a.plan.target).toBeLessThan(a.plan.entry);
    expect(a.summary).toMatch(/support/i);
  });

  it("a mirrored breakout is a downside CONFIRMED breakdown", () => {
    const up = brk();
    const a = run(mirror(up))!;
    expect(a.status).toBe("BREAKOUT_CONFIRMED");
    expect(a.direction).toBe(-1);
    expect(a.plan.side).toBe("SELL");
  });
});

describe("instruments without volume (indices)", () => {
  it("volume is dropped from the evidence (not counted as a failure) and the setup is still recognised", () => {
    const noVol = coiling().map((c) => ({ ...c, volume: 0 }));
    const a = run(noVol);
    expect(a).not.toBeNull();
    expect(a!.factors.find((f) => f.key === "volume")).toBeUndefined();
    expect(a!.volumeRatio).toBeUndefined();
  });
});

describe("robustness", () => {
  it("never throws or returns non-finite numbers on odd data", () => {
    const flat = Array.from({ length: 120 }, (_, i): Candle => ({ time: T0 + i * 3600, open: 100, high: 100, low: 100, close: 100, volume: 0 }));
    expect(() => run(flat)).not.toThrow();
    const spiky = build([{ n: 120, from: 100, to: 100, amp: 25 }], 3);
    const a = run(spiky);
    if (a) {
      for (const v of [a.level, a.score, a.plan.entry, a.plan.stopLoss, a.plan.target, a.plan.riskReward, a.distancePct]) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it("labels exist for every status", () => {
    expect(Object.keys(BREAKOUT_LABELS)).toEqual(["PRE_BREAKOUT", "BREAKOUT_CONFIRMED", "BREAKOUT_FAILED"]);
  });

  it("is deterministic for the same input", () => {
    const full = [...coiling(), ...build([{ n: 10, from: 119.4, to: 124, amp: 0.2, vol: 2500 }])];
    expect(run(full.slice(0, 82))).toEqual(run(full.slice(0, 82)));
  });
});

describe("follow-through statistic", () => {
  it("returns null when the history holds no completed pre-breakout setups (a steady decline never sits under resistance)", () => {
    const falling = build([{ n: 200, from: 150, to: 100, amp: 0.2 }]);
    expect(preBreakoutFollowThrough(falling, { candlesPerDay: D, lookbackDays: 10 })).toBeNull();
  });

  it("counts a setup that broke out within 3 days as a hit, and reports sane numbers", () => {
    const c = retime([...coilFixture(), ...build([{ n: 1, from: 119.5, to: 122.6, amp: 0.05, vol: 3600 }, { n: 30, from: 122.6, to: 130, amp: 0.2, vol: 2000 }], 11)]);
    const f = preBreakoutFollowThrough(c, { candlesPerDay: D, lookbackDays: 10 })!;
    expect(f).not.toBeNull();
    expect(f.occurrences).toBeGreaterThanOrEqual(1);
    expect(f.brokeOut).toBeLessThanOrEqual(f.occurrences);
    expect(f.rate).toBeGreaterThan(0);
    expect(f.rate).toBeLessThanOrEqual(100);
    expect(f.horizonCandles).toBe(18);
  });

  it("does not count setups whose outcome window has not elapsed yet", () => {
    expect(preBreakoutFollowThrough(coilFixture(), { candlesPerDay: D, lookbackDays: 10 })).toBeNull();
  });
});

import { candleCloseAfter, estimateBreakoutTiming } from "@/lib/breakout/timing";
import { preBreakoutFollowThrough as ptFollow, pooledFollowThrough } from "@/lib/breakout/followThrough";

describe("breakout timing estimate", () => {
  it("steps candle closes through the NSE session and skips weekends", () => {
    const IST = 19800;
    const fri1415 = Date.UTC(2026, 0, 9, 14, 15) / 1000 - IST; // Fri 9 Jan 2026, 14:15 IST start of the last 1h slot
    // the candle itself closes 15:15; the next one is Monday 10:15 IST (Mon 12 Jan)
    expect(candleCloseAfter(fri1415, 0, "1h")).toBe(Date.UTC(2026, 0, 9, 15, 15) / 1000 - IST);
    expect(candleCloseAfter(fri1415, 1, "1h")).toBe(Date.UTC(2026, 0, 12, 10, 15) / 1000 - IST);
    expect(candleCloseAfter(fri1415, 7, "1h")).toBe(Date.UTC(2026, 0, 13, 10, 15) / 1000 - IST);
  });

  it("gives a clock-time window for a coiling setup, inside its own expiry", () => {
    const c = coilFixture();
    const a = run(c)!;
    expect(a.phase).toBe("coiling");
    const t = estimateBreakoutTiming(c, a, null, "1h")!;
    expect(t.kind).toBe("expected");
    expect(t.basis).toBe("volatility-model");
    expect(t.earliest!).toBeLessThanOrEqual(t.likely);
    expect(t.likely).toBeLessThanOrEqual(t.latest!);
    expect(t.latest!).toBeLessThanOrEqual(t.expiresAt!);
    expect(t.likely).toBeGreaterThan(c.at(-1)!.time);
    expect(t.summary).toMatch(/IST/);
    expect(t.summary).toMatch(/estimate/i);
  });

  it("uses the stock's own breakout history when there is enough of it", () => {
    const c = coilFixture();
    const a = run(c)!;
    const ft = { occurrences: 8, brokeOut: 6, rate: 75, horizonCandles: 18, delay: { median: 5, p25: 3, p75: 9, samples: 6 } };
    const t = estimateBreakoutTiming(c, a, ft, "1h")!;
    expect(t.basis).toBe("this-stock-history");
    expect(t.likelyCandles).toBeLessThanOrEqual(5);
    expect(t.breakoutChancePct).toBe(75);
  });

  it("a triggered break reports when the hold test completes; confirmed / failed report when they happened", () => {
    const trig = brk(120.9, []);
    const a = run(trig)!;
    expect(estimateBreakoutTiming(trig, a, null, "1h")!.kind).toBe("hold-test");
    const conf = brk();
    expect(estimateBreakoutTiming(conf, run(conf)!, null, "1h")!.kind).toBe("confirmed");
  });

  it("pooling follow-through across stocks gives a bigger sample than any single stock", () => {
    const one = ptFollow(coilFixture(), { candlesPerDay: D, lookbackDays: 10 });
    const pooled = pooledFollowThrough([{ candles: coilFixture() }, { candles: brk() }], { candlesPerDay: D, lookbackDays: 10 });
    expect((pooled?.occurrences ?? 0)).toBeGreaterThanOrEqual(one?.occurrences ?? 0);
  });
});
