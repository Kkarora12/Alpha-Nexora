import { Candle } from "@/types";
import { Granularity, GRANULARITIES, historyCandles } from "@/lib/granularity";
import { MarketDataProvider, ProviderQuote, buildQuote, sanitizeCandles } from "./types";
import { fetchJson } from "./http";

// ---------------------------------------------------------------------------
// Yahoo Finance -- free, unofficial, no API key. The only provider in this app
// verified to support both granularities. Ticker format for NSE: "RELIANCE.NS".
//
// interval/range come from lib/granularity.ts's GRANULARITIES config:
//   1h -> interval=60m, range=3mo  (~64 trading days of hourly candles)
//   5m -> interval=5m,  range=60d  (Yahoo hard-caps 5-minute history to ~60 days;
//                                   trimmed to historyTradingDays afterwards)
// ---------------------------------------------------------------------------

export type YahooChartResponse = {
  chart?: {
    result?: Array<{
      meta?: { regularMarketPrice?: number };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open: (number | null)[];
          high: (number | null)[];
          low: (number | null)[];
          close: (number | null)[];
          volume: (number | null)[];
        }>;
      };
    }> | null;
  };
};

async function fetchCandles(ticker: string, granularity: Granularity): Promise<ProviderQuote | null> {
  const { interval, range } = GRANULARITIES[granularity].yahoo;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?range=${range}&interval=${interval}`;
  const data = await fetchJson<YahooChartResponse>(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      Accept: "application/json",
    },
  });
  return parseYahooChart(data, granularity);
}

/** Raw Yahoo chart response -> clean, capped candles plus the live price (or null if unusable). */
export function parseYahooCandles(data: YahooChartResponse | null, maxCandles: number): { candles: Candle[]; livePrice?: number } | null {
  const result = data?.chart?.result?.[0];
  const timestamp = result?.timestamp;
  const quote = result?.indicators?.quote?.[0];
  if (!result || !timestamp || !quote) return null;

  const raw: Candle[] = [];
  for (let i = 0; i < timestamp.length; i++) {
    const open = quote.open[i];
    const high = quote.high[i];
    const low = quote.low[i];
    const close = quote.close[i];
    if (open == null || high == null || low == null || close == null) continue; // Yahoo emits null bars for halts/gaps
    raw.push({ time: timestamp[i], open, high, low, close, volume: quote.volume[i] ?? 0 });
  }

  const live = result.meta?.regularMarketPrice;
  return { candles: sanitizeCandles(raw, maxCandles), livePrice: Number.isFinite(live) && (live as number) > 0 ? (live as number) : undefined };
}

/** Exported for tests: turns a raw Yahoo chart response into a ProviderQuote (or null). */
export function parseYahooChart(data: YahooChartResponse | null, granularity: Granularity): ProviderQuote | null {
  const parsed = parseYahooCandles(data, historyCandles(granularity));
  return parsed ? buildQuote(parsed.candles, parsed.livePrice) : null;
}

export const yahooFinance: MarketDataProvider = {
  id: "yahoo",
  label: "Yahoo Finance",
  isConfigured: () => true, // no API key required
  fetchCandles,
};
