import { Candle } from "@/types";
import { Granularity, historyCandles } from "@/lib/granularity";
import { MarketDataProvider, ProviderQuote, buildQuote, sanitizeCandles } from "./types";
import { fetchJson } from "./http";

// ---------------------------------------------------------------------------
// Polygon.io -- needs an API key; covers US equities, NOT NSE/BSE, so it
// declines NSE-style tickers ("X.NS", "^INDEX") instead of sending requests
// that can only fail. Useful as a swap-in if you re-target this scanner at US
// stocks. Set POLYGON_API_KEY in .env.local to activate this provider.
// ---------------------------------------------------------------------------

type PolygonAggsResponse = {
  results?: { t: number; o: number; h: number; l: number; c: number; v: number }[];
};

function isConfigured() {
  return Boolean(process.env.POLYGON_API_KEY);
}

async function fetchCandles(ticker: string, granularity: Granularity): Promise<ProviderQuote | null> {
  if (granularity !== "1h") return null; // not verified for any other granularity -- see types.ts
  const apiKey = process.env.POLYGON_API_KEY;
  if (!apiKey || ticker.includes(".") || ticker.startsWith("^")) return null;

  const to = new Date();
  const from = new Date();
  from.setMonth(from.getMonth() - 3);
  const fmt = (d: Date) => d.toISOString().split("T")[0];

  const url = `https://api.polygon.io/v2/aggs/ticker/${encodeURIComponent(ticker)}/range/1/hour/${fmt(from)}/${fmt(to)}?sort=asc&limit=500&apiKey=${apiKey}`;
  const data = await fetchJson<PolygonAggsResponse>(url);
  if (!data?.results) return null;

  const raw: Candle[] = data.results.map((r) => ({ time: Math.floor(r.t / 1000), open: r.o, high: r.h, low: r.l, close: r.c, volume: r.v }));
  return buildQuote(sanitizeCandles(raw, historyCandles(granularity)));
}

export const polygon: MarketDataProvider = {
  id: "polygon",
  label: "Polygon.io",
  isConfigured,
  fetchCandles,
};
