import { describe, it, expect } from "vitest";
import { sma, ema, rsi, vwap, priorRange, detectBreakout, detectVolumeSpike, supportResistance } from "@/lib/indicators";
import { makeCandles } from "./helpers";

describe("basic indicators", () => {
  it("sma averages the trailing window and is NaN until warm", () => {
    const out = sma([1, 2, 3, 4, 5], 3);
    expect(out.slice(0, 2).every(Number.isNaN)).toBe(true);
    expect(out.slice(2)).toEqual([2, 3, 4]);
  });

  it("ema seeds from the first value", () => {
    const out = ema([10, 10, 10], 3);
    expect(out).toEqual([10, 10, 10]);
  });

  it("rsi is 100-ish on a pure uptrend and low on a pure downtrend", () => {
    const up = rsi(Array.from({ length: 40 }, (_, i) => 100 + i));
    const down = rsi(Array.from({ length: 40 }, (_, i) => 200 - i));
    expect(up[39]).toBeGreaterThan(99);
    expect(down[39]).toBeLessThan(1);
  });
});

describe("vwap", () => {
  it("resets at the start of each IST trading day", () => {
    const c = makeCandles(12, { perDay: 6 }); // two sessions
    const v = vwap(c);
    // first candle of day 2 equals its own typical price (cumulative sums were reset)
    const d2 = c[6];
    expect(v[6]).toBeCloseTo((d2.high + d2.low + d2.close) / 3, 8);
    // and differs from a never-reset cumulative VWAP
    expect(v[11]).not.toBeCloseTo(v[5], 6);
  });

  it("is NaN (unavailable) when no volume has traded, e.g. indices", () => {
    const v = vwap(makeCandles(8, { volume: 0 }));
    expect(v.every(Number.isNaN)).toBe(true);
  });
});

describe("window helpers", () => {
  it("priorRange excludes the latest candle and clamps on short history", () => {
    const c = makeCandles(5);
    const r = priorRange(c, 100);
    expect(r.high).toBe(Math.max(...c.slice(0, -1).map((x) => x.high)));
    expect(r.low).toBe(Math.min(...c.slice(0, -1).map((x) => x.low)));
  });

  it("detectBreakout / detectVolumeSpike are false without enough history", () => {
    const c = makeCandles(10);
    expect(detectBreakout(c, 120)).toBe(false);
    expect(detectVolumeSpike(c, 120)).toBe(false);
  });

  it("detectVolumeSpike fires on a genuine spike", () => {
    const c = makeCandles(30, { volume: 1000 });
    c[c.length - 1].volume = 5000;
    expect(detectVolumeSpike(c, 20)).toBe(true);
  });

  it("supportResistance spans the requested window including the latest candle", () => {
    const c = makeCandles(50);
    const { support, resistance } = supportResistance(c, 10);
    expect(resistance).toBe(Math.max(...c.slice(-10).map((x) => x.high)));
    expect(support).toBe(Math.min(...c.slice(-10).map((x) => x.low)));
  });
});
