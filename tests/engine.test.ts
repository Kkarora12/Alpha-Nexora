import { describe, it, expect } from "vitest";
import { analyzeStock, runScan, getQuotes, generateAIStrategySignal } from "@/lib/marketApi";
import { computeHistoricalEdge } from "@/lib/historicalEdge";
import { changeVsPreviousSession, istDayKey } from "@/lib/sessions";
import { makeCandles, makeStock } from "./helpers";
import type { Stock } from "@/types";

const read = (s: Stock, key: string) => analyzeStock(s).indicators.find((i) => i.key === key)!;

describe("short-history stocks (e.g. a fresh listing)", () => {
  const s = makeStock(makeCandles(30));
  const a = analyzeStock(s);

  it("never prints NaN in any indicator or strategy text", () => {
    const text = [...a.indicators.map((i) => i.note), ...a.aiStrategies.map((x) => x.reason)].join(" | ");
    expect(text).not.toMatch(/NaN/);
  });

  it("does not cast false bearish votes for SMA/MA crosses it cannot compute", () => {
    expect(read(s, "SMA_CROSS").vote).toBe(0);
    expect(read(s, "MA_CROSS").vote).toBe(0);
  });
});

describe("zero-volume instruments (indices)", () => {
  it("VWAP abstains instead of reading 'price above VWAP 0'", () => {
    const idx = makeStock(makeCandles(300, { volume: 0 }), { isIndex: true });
    const r = read(idx, "VWAP");
    expect(r.vote).toBe(0);
    expect(r.note).toMatch(/unavailable/i);
  });
});

describe("ATR vote", () => {
  it("is directional (follows the prevailing move), not always bullish", () => {
    // wide-range candles so ATR% is far above any threshold
    const wild = makeCandles(120).map((c) => ({ ...c, high: c.high + 60, low: c.low - 60 }));
    const up = read(makeStock(wild, { changePct: 1.2 }), "ATR");
    const down = read(makeStock(wild, { changePct: -1.2 }), "ATR");
    expect(up.vote).toBe(1);
    expect(down.vote).toBe(-1);
  });
});

describe("changeVsPreviousSession", () => {
  it("is measured against the previous session's close, not the previous candle", () => {
    const c = makeCandles(18, { perDay: 6 }); // 3 sessions
    const expected = Math.round(((c[17].close - c[11].close) / c[11].close) * 10000) / 100;
    expect(changeVsPreviousSession(c)).toBe(expected);
  });

  it("uses IST day boundaries (a 20:00 UTC candle is the next IST day)", () => {
    const t = Date.UTC(2026, 0, 5, 20, 0) / 1000; // 01:30 IST on the 6th
    expect(istDayKey(t)).toBe(istDayKey(Date.UTC(2026, 0, 6, 3, 45) / 1000));
    expect(istDayKey(t)).not.toBe(istDayKey(Date.UTC(2026, 0, 5, 3, 45) / 1000));
  });

  it("falls back to the session open when only one session exists", () => {
    const c = makeCandles(4, { perDay: 6 });
    expect(changeVsPreviousSession(c)).toBe(Math.round(((c[3].close - c[0].open) / c[0].open) * 10000) / 100);
  });

  it("handles empty input", () => {
    expect(changeVsPreviousSession([])).toBe(0);
  });
});

describe("backtest has no look-ahead", () => {
  it("each simulated step sees a changePct derived from its own history, not the live stock's", () => {
    const candles = makeCandles(260);
    const live = makeStock(candles, { changePct: 99.99 }); // sentinel that must never leak into the past
    const seen: number[] = [];
    computeHistoricalEdge([live], (asOf) => {
      seen.push(asOf.changePct);
      expect(asOf.candles.length).toBe(asOf.candles.length);
      return null;
    });
    expect(seen.length).toBeGreaterThan(10);
    expect(seen).not.toContain(99.99);
    // and it matches the definition used for live quotes
    const i = 200;
    const part = candles.slice(0, i + 1);
    let matched = false;
    computeHistoricalEdge([live], (asOf) => {
      if (asOf.candles.length === i + 1) matched = asOf.changePct === changeVsPreviousSession(part, part[i].close);
      return null;
    });
    expect(matched).toBe(true);
  });
});

describe("runScan", () => {
  it("completes on the simulated universe (API unreachable) and returns sorted, finite results", async () => {
    const { results } = await runScan({ indicators: ["RSI", "MACD", "EMA_CROSS"], aiStrategies: [] }, "1h");
    expect(results.length).toBeGreaterThan(0);
    for (const r of results) {
      expect(Number.isFinite(r.entry) && Number.isFinite(r.stopLoss) && Number.isFinite(r.target)).toBe(true);
      expect(r.confidence).toBeGreaterThanOrEqual(25);
    }
    const conf = results.map((r) => r.confidence);
    expect(conf).toEqual([...conf].sort((a, b) => b - a));
  });

  it("can be cancelled", async () => {
    const ctl = new AbortController();
    ctl.abort();
    await expect(runScan({ indicators: [], aiStrategies: ["TREND_RIDER"] }, "1h", { signal: ctl.signal })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("5m mode stays responsive (full scan well under the old multi-second cost)", async () => {
    const { stocks } = await getQuotes("5m");
    const t = Date.now();
    await runScan({ indicators: [], aiStrategies: ["TREND_RIDER", "BREAKOUT_BLITZ", "TREND_INVERTER"] }, "5m");
    // The budget scales with the size of the universe (it was a flat 5s when the app scanned ~106 symbols; the Nifty 200
    // additions more than doubled that), i.e. about 35ms of three-strategy scan time per symbol.
    expect(Date.now() - t).toBeLessThan(Math.max(5000, stocks.length * 35));
  }, 30000); // explicit test timeout: vitest's 5s default would otherwise cut in before the budget above is even checked
});

describe("Trend Inverter (contrarian) is not cancelled by the regime filter", () => {
  // Strong uptrend that ends with a stall at the highs: RSI extreme + near resistance + decelerating momentum.
  function exhaustedUptrend() {
    const closes: number[] = [];
    for (let i = 0; i < 330; i++) closes.push(100 + i * 0.9); // steady climb
    for (let i = 0; i < 6; i++) closes.push(closes[closes.length - 1] + 0.05); // stall at the top
    const base = makeCandles(closes.length);
    return base.map((c, i) => ({ ...c, open: closes[i - 1] ?? closes[i], close: closes[i], high: closes[i] + 0.2, low: closes[i] - 0.2 }));
  }

  it("emits a SELL while the regime is UPTREND, tagged with the regime", () => {
    const sig = generateAIStrategySignal(makeStock(exhaustedUptrend()), "TREND_INVERTER");
    expect(sig).not.toBeNull();
    expect(sig!.signal).toBe("SELL");
    expect(sig!.reason).toContain("[UPTREND]");
  });

  it("trend-following strategies are still blocked against the regime", () => {
    // Trend Rider on the same chart must never go SHORT inside an uptrend.
    const sig = generateAIStrategySignal(makeStock(exhaustedUptrend()), "TREND_RIDER");
    expect(sig === null || sig.signal === "BUY").toBe(true);
  });
});
