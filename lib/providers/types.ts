import { Candle } from "@/types";
import { Granularity } from "@/lib/granularity";
import { changeVsPreviousSession } from "@/lib/sessions";

// ---------------------------------------------------------------------------
// Common contract every market-data provider implements. The scanner's API
// route (app/api/market/quotes/route.ts) walks a prioritized list of these
// and uses whichever one returns data first -- that's the "modular, swappable
// or combinable" data layer the brief asks for.
// ---------------------------------------------------------------------------

export type ProviderQuote = {
  ltp: number;
  changePct: number;
  candles: Candle[];
};

export type MarketDataProvider = {
  id: string;
  label: string;
  /** True if this provider has what it needs (API key, etc.) to attempt a fetch. */
  isConfigured: () => boolean;
  /**
   * Fetch the latest quote + recent candles for one symbol at the given
   * granularity. Returns null on any failure OR if this provider doesn't
   * support that granularity -- providers that only have a verified daily
   * endpoint should return null for "1h"/"5m" rather than silently mixing
   * a different candle size into the response (see lib/providers/nseIndia.ts
   * for why that matters).
   */
  fetchCandles: (ticker: string, granularity: Granularity) => Promise<ProviderQuote | null>;
};

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/**
 * Normalises a provider's raw candles into what the indicator math requires:
 * finite numbers only, strictly ascending and de-duplicated by time, a
 * consistent high/low envelope, prices rounded to 2dp (also shrinks the JSON
 * payload -- Yahoo returns float32 noise like 2945.89990234375), and capped to
 * the most recent `maxCandles`.
 */
export function sanitizeCandles(raw: Candle[], maxCandles: number): Candle[] {
  const clean = raw
    .filter(
      (c) =>
        Number.isFinite(c.time) &&
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        c.close > 0
    )
    .map((c) => ({
      time: c.time,
      open: round2(c.open),
      high: round2(Math.max(c.high, c.open, c.close)),
      low: round2(Math.min(c.low, c.open, c.close)),
      close: round2(c.close),
      volume: Number.isFinite(c.volume) && c.volume > 0 ? c.volume : 0,
    }))
    .sort((a, b) => a.time - b.time);

  const out: Candle[] = [];
  for (const c of clean) {
    if (out.length && out[out.length - 1].time === c.time) out[out.length - 1] = c; // keep the latest duplicate
    else out.push(c);
  }
  return out.slice(-maxCandles);
}

/** Builds the ProviderQuote every provider returns, with one consistent definition of `changePct`. */
export function buildQuote(candles: Candle[], ltp?: number): ProviderQuote | null {
  if (candles.length < 2) return null;
  const price = ltp ?? candles[candles.length - 1].close;
  return { ltp: round2(price), changePct: changeVsPreviousSession(candles, price), candles };
}

/** "RELIANCE.NS" -> "RELIANCE"; null for indices ("^NSEI") and anything that isn't a plain NSE equity ticker. */
export function nseEquityBase(yahooTicker: string): string | null {
  return /^[A-Z0-9&-]+\.NS$/.test(yahooTicker) ? yahooTicker.slice(0, -3) : null;
}
