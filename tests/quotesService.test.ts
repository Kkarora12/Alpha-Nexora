import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/providers", () => ({
  resolveQuote: vi.fn(),
  configuredProviders: () => [{ label: "Yahoo Finance" }],
}));

import { resolveQuote } from "@/lib/providers";
import { mapPool, getQuotesPayload, clearQuotesCache } from "@/lib/quotesService";
import { UNIVERSE } from "@/lib/mockData";
import { makeCandles } from "./helpers";

const mocked = vi.mocked(resolveQuote);

beforeEach(() => {
  clearQuotesCache();
  mocked.mockReset();
});

describe("mapPool", () => {
  it("never exceeds the concurrency limit and preserves order", async () => {
    let active = 0, peak = 0;
    const out = await mapPool(Array.from({ length: 40 }, (_, i) => i), 5, async (n) => {
      active++; peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 2));
      active--;
      return n * 2;
    });
    expect(peak).toBeLessThanOrEqual(5);
    expect(out).toEqual(Array.from({ length: 40 }, (_, i) => i * 2));
  });

  it("handles empty input", async () => {
    expect(await mapPool([], 5, async (x) => x)).toEqual([]);
  });
});

describe("getQuotesPayload", () => {
  const live = () => ({ quote: { ltp: 100, changePct: 1, candles: makeCandles(50) }, providerLabel: "Yahoo Finance" });

  it("returns the full universe, marking live vs simulated per symbol", async () => {
    mocked.mockImplementation(async (ticker) => (ticker === "RELIANCE.NS" ? live() : null));
    const p = await getQuotesPayload("1h");
    expect(p.stocks).toHaveLength(UNIVERSE.length);
    expect(p.stocks.find((s) => s.symbol === "RELIANCE")!.dataSource).toBe("live");
    expect(p.stocks.find((s) => s.symbol === "TCS")!.dataSource).toBe("mock");
    expect(p.providersConfigured).toEqual(["Yahoo Finance"]);
  });

  it("serves repeat calls from cache and shares one in-flight fetch between concurrent callers", async () => {
    mocked.mockImplementation(async () => live());
    const [a, b] = await Promise.all([getQuotesPayload("1h"), getQuotesPayload("1h")]);
    expect(a).toBe(b);
    const calls = mocked.mock.calls.length;
    expect(calls).toBe(UNIVERSE.length); // one fetch per symbol, not two
    await getQuotesPayload("1h");
    expect(mocked.mock.calls.length).toBe(calls); // cache hit
    await getQuotesPayload("5m"); // different granularity is a different entry
    expect(mocked.mock.calls.length).toBe(calls + UNIVERSE.length);
  });

  it("stops calling a dead upstream after a run of misses instead of trying the entire 230-instrument universe", async () => {
    mocked.mockResolvedValue(null);
    const p = await getQuotesPayload("1h");
    expect(mocked.mock.calls.length).toBeLessThan(25); // 8 to trip the breaker + at most the in-flight batch
    expect(p.stocks).toHaveLength(UNIVERSE.length);
    expect(p.stocks.every((s) => s.dataSource === "mock")).toBe(true);
  });

  it("keeps going when some symbols miss but others hit (a few bad tickers are not an outage)", async () => {
    let n = 0;
    mocked.mockImplementation(async () => (n++ % 3 === 0 ? live() : null));
    await getQuotesPayload("1h");
    expect(mocked.mock.calls.length).toBe(UNIVERSE.length);
  });

  it("falls back to simulated data for every symbol when all providers fail", async () => {
    mocked.mockResolvedValue(null);
    const p = await getQuotesPayload("1h");
    expect(p.stocks.every((s) => s.dataSource === "mock")).toBe(true);
    expect(p.stocks.every((s) => s.candles.length > 0)).toBe(true);
  });
});
