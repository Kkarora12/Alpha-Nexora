import { Candle } from "@/types";
import { Granularity, historyCandles } from "@/lib/granularity";
import { MarketDataProvider, ProviderQuote, buildQuote, sanitizeCandles } from "./types";
import { fetchJson } from "./http";

// ---------------------------------------------------------------------------
// Finnhub -- optional. Needs an API key; the free tier's candle endpoint is
// primarily US-market coverage (NSE "X.NS" symbols need a paid plan). Index
// tickers are skipped. Set FINNHUB_API_KEY in .env.local to activate.
// resolution=60 gives 1-hour candles.
// ---------------------------------------------------------------------------

type FinnhubCandles = { s?: string; c?: number[]; h?: number[]; l?: number[]; o?: number[]; v?: number[]; t?: number[] };

function isConfigured() {
  return Boolean(process.env.FINNHUB_API_KEY);
}

async function fetchCandles(ticker: string, granularity: Granularity): Promise<ProviderQuote | null> {
  if (granularity !== "1h") return null; // not verified for any other granularity -- see types.ts
  const apiKey = process.env.FINNHUB_API_KEY;
  if (!apiKey || ticker.startsWith("^")) return null;

  const to = Math.floor(Date.now() / 1000);
  const from = to - 60 * 60 * 24 * 90; // ~3 months of hourly bars
  const params = new URLSearchParams({ symbol: ticker, resolution: "60", from: String(from), to: String(to), token: apiKey });
  const data = await fetchJson<FinnhubCandles>(`https://finnhub.io/api/v1/stock/candle?${params}`);
  if (!data || data.s !== "ok" || !data.t || !data.c || !data.o || !data.h || !data.l) return null;

  const { t, o, h, l, c, v } = data;
  const raw: Candle[] = t.map((time, i) => ({ time, open: o[i], high: h[i], low: l[i], close: c[i], volume: v?.[i] ?? 0 }));
  return buildQuote(sanitizeCandles(raw, historyCandles(granularity)));
}

export const finnhub: MarketDataProvider = {
  id: "finnhub",
  label: "Finnhub",
  isConfigured,
  fetchCandles,
};
