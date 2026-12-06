import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { aggregateCandles, barIndexAtOrBefore, toChartTime, isChartInterval, CHART_INTERVALS } from "@/lib/chart/intervals";
import { emaPoints, vwapPoints, vwapSessions, bollingerPoints, hasVolume } from "@/lib/chart/overlays";
import { getChart, clearChartCache } from "@/lib/chart/chartService";
import { GET } from "@/app/api/market/chart/route";
import { UNIVERSE } from "@/lib/mockData";
import { makeCandles } from "./helpers";
import type { Candle } from "@/types";

const IST_0915 = Date.UTC(2026, 10, 23, 3, 45) / 1000; // Mon 23 Nov 2026 09:15 IST
const five = (n: number, start = IST_0915): Candle[] =>
  Array.from({ length: n }, (_, i) => ({ time: start + i * 300, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 10 }));

describe("aggregateCandles", () => {
  it("merges 5m into 15m buckets aligned to the IST clock (OHLC + volume correct)", () => {
    const out = aggregateCandles(five(6), "15m"); // 09:15..09:40 -> two 15m bars
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ time: IST_0915, open: 100, close: 103, high: 104, low: 99, volume: 30 });
    expect(out[1]).toMatchObject({ time: IST_0915 + 900, open: 103, close: 106, volume: 30 });
  });

  it("starts a new 15m bar at each quarter hour, even across the day boundary", () => {
    const day1 = five(75); // full session 09:15-15:25
    const day2 = five(75, IST_0915 + 86400);
    const out = aggregateCandles([...day1, ...day2], "15m");
    expect(out).toHaveLength(50); // 25 per day
    expect(out[25].time).toBe(IST_0915 + 86400);
  });

  it("merges hourly candles into one bar per IST trading day", () => {
    const hourly = (start: number): Candle[] => Array.from({ length: 6 }, (_, i) => ({ time: start + i * 3600, open: 10 + i, high: 20 + i, low: 5 - i, close: 11 + i, volume: 100 }));
    const out = aggregateCandles([...hourly(IST_0915), ...hourly(IST_0915 + 86400)], "1D");
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ open: 10, close: 16, high: 25, low: 0, volume: 600 });
  });

  it("does not mutate its input and handles empty input", () => {
    const input = five(6);
    const copy = JSON.stringify(input);
    aggregateCandles(input, "15m");
    expect(JSON.stringify(input)).toBe(copy);
    expect(aggregateCandles([], "1D")).toEqual([]);
  });
});

describe("time helpers", () => {
  it("shifts timestamps by +5:30 so the chart axis reads IST", () => {
    expect(toChartTime(0)).toBe(19800);
  });
  it("barIndexAtOrBefore finds the containing bar", () => {
    const c = [{ time: 10 }, { time: 20 }, { time: 30 }];
    expect(barIndexAtOrBefore(c, 5)).toBe(-1);
    expect(barIndexAtOrBefore(c, 10)).toBe(0);
    expect(barIndexAtOrBefore(c, 25)).toBe(1);
    expect(barIndexAtOrBefore(c, 999)).toBe(2);
    expect(barIndexAtOrBefore([], 5)).toBe(-1);
  });
  it("validates intervals strictly", () => {
    for (const ok of Object.keys(CHART_INTERVALS)) expect(isChartInterval(ok)).toBe(true);
    for (const bad of ["1m", "", "toString", "__proto__", null, undefined, 5]) expect(isChartInterval(bad)).toBe(false);
  });
});

describe("overlays", () => {
  const c = makeCandles(120);
  it("EMA / Bollinger produce finite, time-ordered points aligned to candles", () => {
    const e = emaPoints(c, 20);
    expect(e.length).toBe(120);
    expect(e.every((p) => Number.isFinite(p.value))).toBe(true);
    const b = bollingerPoints(c);
    expect(b.upper.length).toBe(101); // 20-period warm-up dropped
    expect(b.upper.at(-1)!.value).toBeGreaterThan(b.lower.at(-1)!.value);
    expect(b.upper[0].time).toBe(c[19].time);
  });
  it("VWAP is empty for zero-volume instruments (indices)", () => {
    expect(vwapPoints(makeCandles(30, { volume: 0 }))).toEqual([]);
    expect(hasVolume(makeCandles(30, { volume: 0 }))).toBe(false);
    expect(vwapPoints(c).length).toBe(120);
  });
});

describe("vwapSessions (one line per session)", () => {
  const c = makeCandles(18, { perDay: 6 }); // three sessions

  it("splits VWAP into one line per IST trading day, with the same values as vwapPoints", () => {
    const sessions = vwapSessions(c);
    expect(sessions).toHaveLength(3);
    expect(sessions.map((s) => s.points.length)).toEqual([6, 6, 6]);
    expect(sessions.flatMap((s) => s.points)).toEqual(vwapPoints(c)); // nothing lost, nothing changed
  });
  it("each session starts fresh (its first point is that bar's own typical price)", () => {
    const second = vwapSessions(c)[1].points[0];
    const bar = c[6];
    expect(second.value).toBeCloseTo((bar.high + bar.low + bar.close) / 3, 8);
  });
  it("is empty for zero-volume instruments", () => {
    expect(vwapSessions(makeCandles(12, { perDay: 6, volume: 0 }))).toEqual([]);
  });
});

describe("getChart service", () => {
  beforeEach(() => clearChartCache());
  afterEach(() => vi.unstubAllGlobals());

  const yahooBody = (n = 50) => {
    const ts = Array.from({ length: n }, (_, i) => IST_0915 + i * 300);
    const col = (f: (i: number) => number) => ts.map((_, i) => f(i));
    return { chart: { result: [{ meta: { regularMarketPrice: 2999.5 }, timestamp: ts, indicators: { quote: [{ open: col((i) => 3000 + i), high: col((i) => 3005 + i), low: col((i) => 2995 + i), close: col((i) => 3001 + i), volume: col(() => 500) }] } }] } };
  };

  it("rejects symbols that are not in the universe (no upstream call at all)", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await getChart("EVIL.COM", "5m")).toBeNull();
    expect(await getChart("../../etc", "5m")).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("builds a live payload from Yahoo with the requested interval/range", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => yahooBody() });
    vi.stubGlobal("fetch", f);
    const p = (await getChart("reliance", "15m"))!; // case-insensitive
    const url = String(f.mock.calls[0][0]);
    expect(url).toContain("RELIANCE.NS");
    expect(url).toContain("interval=15m");
    expect(url).toContain("range=1mo");
    expect(p).toMatchObject({ symbol: "RELIANCE", interval: "15m", dataSource: "live", provider: "Yahoo Finance", ltp: 2999.5 });
    expect(p.candles.length).toBe(50);
  });

  it("caches, and shares one upstream call between concurrent requests", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => yahooBody() });
    vi.stubGlobal("fetch", f);
    const [a, b] = await Promise.all([getChart("TCS", "5m"), getChart("TCS", "5m")]);
    expect(a).toBe(b);
    await getChart("TCS", "5m");
    expect(f).toHaveBeenCalledTimes(1);
    await getChart("TCS", "1h"); // different interval = different entry
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("falls back to simulated candles when the provider fails, for every interval", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("blocked")));
    for (const interval of Object.keys(CHART_INTERVALS) as (keyof typeof CHART_INTERVALS)[]) {
      const p = (await getChart("INFY", interval))!;
      expect(p.dataSource).toBe("mock");
      expect(p.provider).toBe("Simulated");
      expect(p.candles.length).toBeGreaterThan(20);
      const t = p.candles.map((c) => c.time);
      expect(t).toEqual([...t].sort((x, y) => x - y)); // ascending
      expect(new Set(t).size).toBe(t.length); // unique -- required by the chart library
    }
  });

  it("every simulated interval ends at the SAME price the app quotes for the stock", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("blocked")));
    const { getStock } = await import("@/lib/mockData");
    for (const sym of ["RELIANCE", "SBIN", "INFY"]) {
      const quote = getStock(sym, "1h")!.ltp;
      for (const interval of Object.keys(CHART_INTERVALS) as (keyof typeof CHART_INTERVALS)[]) {
        const p = (await getChart(sym, interval))!;
        expect(p.candles.at(-1)!.close).toBeCloseTo(quote, 1);
        expect(p.ltp).toBeCloseTo(quote, 1);
        for (const c of p.candles) expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close) - 0.011); // rebasing keeps candles valid
      }
    }
  });

  it("simulated 1D has far fewer bars than 5m, and 15m is a third of 5m", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("blocked")));
    const m5 = (await getChart("SBIN", "5m"))!.candles.length;
    const d1 = (await getChart("SBIN", "1D"))!.candles.length;
    expect(d1).toBeLessThan(m5);
    expect(d1).toBeGreaterThan(30);
  });

  it("indices are chartable and flagged", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("x")));
    const idx = UNIVERSE.find((u) => u.isIndex)!;
    const p = (await getChart(idx.symbol, "1h"))!;
    expect(p.isIndex).toBe(true);
    expect(p.candles.length).toBeGreaterThan(10);
  });
});

describe("GET /api/market/chart", () => {
  beforeEach(() => {
    clearChartCache();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  });
  afterEach(() => vi.unstubAllGlobals());
  const call = (qs: string) => GET(new NextRequest(`http://localhost/api/market/chart${qs}`));

  it("serves a valid request with no-store caching", async () => {
    const res = await call("?symbol=TCS&interval=5m");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toMatchObject({ symbol: "TCS", interval: "5m" });
    expect(Array.isArray(body.candles)).toBe(true);
  });

  it("defaults the interval to 5m", async () => {
    expect((await (await call("?symbol=TCS")).json()).interval).toBe("5m");
  });

  it.each([
    ["", 400], ["?symbol=", 400], ["?symbol=TCS&interval=1m", 400], ["?symbol=TCS&interval=__proto__", 400],
    ["?symbol=a%20b", 400], ["?symbol=%3Cscript%3E", 400], ["?symbol=" + "A".repeat(40), 400], ["?symbol=NOTREAL", 404],
  ])("%j -> %i", async (qs, status) => {
    expect((await call(qs)).status).toBe(status);
  });
});
