import { describe, it, expect, vi, afterEach } from "vitest";
import { sanitizeCandles, buildQuote, nseEquityBase } from "@/lib/providers/types";
import { parseYahooChart } from "@/lib/providers/yahoo";
import { fetchJson } from "@/lib/providers/http";
import { twelveData } from "@/lib/providers/twelveData";
import { polygon } from "@/lib/providers/polygon";
import { makeCandles } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("nseEquityBase", () => {
  it("extracts plain NSE equities and rejects indices / other formats", () => {
    expect(nseEquityBase("RELIANCE.NS")).toBe("RELIANCE");
    expect(nseEquityBase("M&M.NS")).toBe("M&M");
    expect(nseEquityBase("^NSEI")).toBeNull();
    expect(nseEquityBase("NIFTY_PVT_BANK.NS")).toBeNull();
    expect(nseEquityBase("AAPL")).toBeNull();
  });
});

describe("sanitizeCandles", () => {
  const good = makeCandles(10);
  it("drops non-finite rows, sorts, de-duplicates by time and caps length", () => {
    const messy = [
      good[3], good[1], { ...good[2], close: NaN }, good[0], good[1], // dup of [1]
      { ...good[4], open: Infinity },
    ];
    const out = sanitizeCandles(messy, 100);
    expect(out.map((c) => c.time)).toEqual([good[0].time, good[1].time, good[3].time]);
    expect(sanitizeCandles(good, 4)).toHaveLength(4);
    expect(sanitizeCandles(good, 4)[3].time).toBe(good[9].time); // keeps the most recent
  });

  it("repairs an inconsistent high/low envelope and rounds to 2dp", () => {
    const [c] = sanitizeCandles([{ time: 1, open: 100.12345, high: 99, low: 101, close: 100.5, volume: -5 }], 10);
    expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
    expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
    expect(c.open).toBe(100.12);
    expect(c.volume).toBe(0);
  });
});

describe("buildQuote", () => {
  it("needs at least two candles and reports a daily (not per-candle) change", () => {
    expect(buildQuote(makeCandles(1))).toBeNull();
    const c = makeCandles(18);
    const q = buildQuote(c)!;
    expect(q.changePct).toBe(Math.round(((c[17].close - c[11].close) / c[11].close) * 10000) / 100);
  });
});

describe("parseYahooChart", () => {
  const ts = makeCandles(40).map((c) => c.time);
  const col = (v: number) => ts.map(() => v);
  const chart = (over: object = {}) => ({
    chart: { result: [{ meta: { regularMarketPrice: 123.456 }, timestamp: ts,
      indicators: { quote: [{ open: col(100), high: col(110), low: col(95), close: col(105), volume: col(1000) }] }, ...over }] },
  });

  it("parses a normal response and uses the live price as ltp", () => {
    const q = parseYahooChart(chart(), "1h")!;
    expect(q.candles).toHaveLength(40);
    expect(q.ltp).toBe(123.46);
  });

  it("skips null bars (halts/gaps)", () => {
    const c = chart();
    c.chart.result[0].indicators.quote[0].close[5] = null as unknown as number;
    expect(parseYahooChart(c, "1h")!.candles).toHaveLength(39);
  });

  it.each([null, {}, { chart: { result: null } }, { chart: { result: [{}] } }, { chart: { result: [{ timestamp: [1], indicators: {} }] } }])(
    "returns null instead of throwing on malformed payload %#",
    (bad) => {
      expect(parseYahooChart(bad as never, "1h")).toBeNull();
    }
  );

  it("caps history to the configured depth for the granularity", () => {
    const many = Array.from({ length: 900 }, (_, i) => 1_700_000_000 + i * 3600);
    const c = (v: number) => many.map(() => v);
    const q = parseYahooChart({ chart: { result: [{ timestamp: many, indicators: { quote: [{ open: c(1), high: c(2), low: c(1), close: c(1.5), volume: c(1) }] } }] } }, "1h")!;
    expect(q.candles).toHaveLength(384); // 64 trading days * 6
  });
});

describe("fetchJson", () => {
  it("returns parsed JSON on success", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ a: 1 }) }));
    expect(await fetchJson("http://x")).toEqual({ a: 1 });
  });

  it("retries once on a 429 and then succeeds", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: 1 }) });
    vi.stubGlobal("fetch", f);
    expect(await fetchJson("http://x")).toEqual({ ok: 1 });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("does not retry a 404 and never throws on network errors", async () => {
    const f404 = vi.fn().mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });
    vi.stubGlobal("fetch", f404);
    expect(await fetchJson("http://x")).toBeNull();
    expect(f404).toHaveBeenCalledTimes(1);

    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("boom")));
    expect(await fetchJson("http://x")).toBeNull();
  });

  it("does not retry network errors or timeouts (an unreachable upstream must fail fast)", async () => {
    const f = vi.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    vi.stubGlobal("fetch", f);
    expect(await fetchJson("http://x")).toBeNull();
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("passes a timeout signal to fetch", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });
    vi.stubGlobal("fetch", f);
    await fetchJson("http://x");
    expect(f.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });
});

describe("keyed providers", () => {
  it("Twelve Data converts the Yahoo ticker to symbol+exchange and parses IST timestamps", async () => {
    vi.stubEnv("TWELVE_DATA_API_KEY", "k");
    const f = vi.fn().mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ values: [
        { datetime: "2026-01-06 09:15:00", open: "11", high: "12", low: "10", close: "11.5", volume: "10" },
        { datetime: "2026-01-05 09:15:00", open: "10", high: "11", low: "9", close: "10.5", volume: "10" },
      ] }),
    });
    vi.stubGlobal("fetch", f);
    const q = (await twelveData.fetchCandles("RELIANCE.NS", "1h"))!;
    const url = new URL(f.mock.calls[0][0]);
    expect(url.searchParams.get("symbol")).toBe("RELIANCE");
    expect(url.searchParams.get("exchange")).toBe("NSE");
    expect(q.candles[0].time).toBe(Date.UTC(2026, 0, 5, 3, 45) / 1000); // 09:15 IST, ascending
    expect(await twelveData.fetchCandles("^NSEI", "1h")).toBeNull(); // indices unsupported, no request wasted
    expect(await twelveData.fetchCandles("RELIANCE.NS", "5m")).toBeNull(); // unverified granularity
  });

  it("Polygon declines NSE tickers without making a request", async () => {
    vi.stubEnv("POLYGON_API_KEY", "k");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    expect(await polygon.fetchCandles("TCS.NS", "1h")).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
});
