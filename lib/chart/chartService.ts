import { Candle } from "@/types";
import { UNIVERSE, getStock as getMockStock } from "@/lib/mockData";
import { fetchJson } from "@/lib/providers/http";
import { parseYahooCandles, YahooChartResponse } from "@/lib/providers/yahoo";
import { changeVsPreviousSession } from "@/lib/sessions";
import { CHART_INTERVALS, ChartInterval, aggregateCandles } from "./intervals";
import type { ChartPayload } from "./types";

// ---------------------------------------------------------------------------
// Server-side chart data for GET /api/market/chart.
//
// One symbol + one interval per request (far lighter than the full-universe
// quotes payload). Symbols are checked against the app's own universe, so the
// endpoint can never be used to make the server fetch arbitrary tickers.
// Results are cached briefly and concurrent identical requests share one
// upstream call. If Yahoo can't serve it, the response falls back to simulated
// candles (flagged dataSource: "mock") instead of failing.
// ---------------------------------------------------------------------------

export type { ChartPayload };

const TTL_LIVE_MS = 15_000;
const TTL_MOCK_MS = 5_000;
const MAX_ENTRIES = 600; // bounded LRU-style cache across 230 instruments x 4 intervals

const cache = new Map<string, { payload: ChartPayload; expires: number }>();
const inFlight = new Map<string, Promise<ChartPayload>>();

type UniverseEntry = (typeof UNIVERSE)[number];

async function fetchLive(u: UniverseEntry, interval: ChartInterval): Promise<{ candles: Candle[]; livePrice?: number } | null> {
  if (!u.yahooTicker) return null;
  const cfg = CHART_INTERVALS[interval];
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(u.yahooTicker)}?range=${cfg.yahooRange}&interval=${cfg.yahooInterval}`;
  const data = await fetchJson<YahooChartResponse>(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
      Accept: "application/json",
    },
  });
  const parsed = parseYahooCandles(data, cfg.maxCandles);
  return parsed && parsed.candles.length >= 2 ? parsed : null;
}

function simulated(u: UniverseEntry, interval: ChartInterval): Candle[] {
  const cfg = CHART_INTERVALS[interval];
  const base = getMockStock(u.symbol, cfg.mockBase)?.candles ?? [];
  const candles = (cfg.mockAggregate === "none" ? base : aggregateCandles(base, cfg.mockAggregate)).slice(-cfg.maxCandles);
  // The simulated 5m / 1h / daily series are generated independently and can end up several % apart.
  // Rebase them so every interval ends at the SAME price the rest of the app shows for this stock
  // (tables, ticker, trade ticket) -- otherwise the chart and the order ticket would disagree.
  const quote = getMockStock(u.symbol, "1h")?.ltp;
  const last = candles[candles.length - 1];
  if (!quote || !last || !(last.close > 0)) return candles;
  const k = quote / last.close;
  const r2 = (n: number) => Math.round(n * k * 100) / 100;
  return candles.map((c) => ({ ...c, open: r2(c.open), high: r2(c.high), low: r2(c.low), close: r2(c.close) }));
}

async function build(u: UniverseEntry, interval: ChartInterval, key: string): Promise<ChartPayload> {
  const live = await fetchLive(u, interval);
  const candles = live?.candles ?? simulated(u, interval);
  const last = candles[candles.length - 1];
  const ltp = live?.livePrice ?? last?.close ?? u.basePrice;
  const payload: ChartPayload = {
    symbol: u.symbol,
    name: u.name,
    interval,
    isIndex: Boolean(u.isIndex),
    candles,
    ltp,
    changePct: candles.length ? changeVsPreviousSession(candles, ltp) : 0,
    dataSource: live ? "live" : "mock",
    provider: live ? "Yahoo Finance" : "Simulated",
    asOf: new Date().toISOString(),
  };
  cache.set(key, { payload, expires: Date.now() + (live ? TTL_LIVE_MS : TTL_MOCK_MS) });
  while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
  return payload;
}

/** Returns null if `symbol` is not in the app's universe. */
export function getChart(symbol: string, interval: ChartInterval): Promise<ChartPayload | null> {
  const u = UNIVERSE.find((x) => x.symbol === symbol.toUpperCase());
  if (!u) return Promise.resolve(null);

  const key = `${u.symbol}|${interval}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.payload);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const p = build(u, interval, key).finally(() => inFlight.delete(key));
  inFlight.set(key, p);
  return p;
}

/** Test hook. */
export function clearChartCache() {
  cache.clear();
  inFlight.clear();
}
