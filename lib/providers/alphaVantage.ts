import { Candle } from "@/types";
import { Granularity, historyCandles } from "@/lib/granularity";
import { MarketDataProvider, ProviderQuote, buildQuote, nseEquityBase, sanitizeCandles } from "./types";
import { fetchJson } from "./http";

// ---------------------------------------------------------------------------
// Alpha Vantage -- free tier available, but needs an API key and is heavily
// rate limited (historically ~25 requests/day; check alphavantage.co) -- far
// below this app's 230-instrument universe, so treat it as a fallback only. NSE
// isn't covered directly; BSE-listed symbols work with a ".BSE" suffix, which
// is derived here from the Yahoo ticker ("RELIANCE.NS" -> "RELIANCE.BSE").
// Indices are skipped. Uses TIME_SERIES_INTRADAY at 60min. Set
// ALPHA_VANTAGE_API_KEY in .env.local to activate this provider.
// ---------------------------------------------------------------------------

type AlphaVantageIntraday = {
  "Time Series (60min)"?: Record<string, { "1. open": string; "2. high": string; "3. low": string; "4. close": string; "5. volume": string }>;
};

function isConfigured() {
  return Boolean(process.env.ALPHA_VANTAGE_API_KEY);
}

async function fetchCandles(ticker: string, granularity: Granularity): Promise<ProviderQuote | null> {
  if (granularity !== "1h") return null; // not verified for any other granularity -- see types.ts
  const apiKey = process.env.ALPHA_VANTAGE_API_KEY;
  const base = nseEquityBase(ticker);
  if (!apiKey || !base) return null;

  const params = new URLSearchParams({
    function: "TIME_SERIES_INTRADAY",
    symbol: `${base}.BSE`,
    interval: "60min",
    outputsize: "full",
    apikey: apiKey,
  });
  const data = await fetchJson<AlphaVantageIntraday>(`https://www.alphavantage.co/query?${params}`);
  const series = data?.["Time Series (60min)"]; // absent on errors and rate-limit notices
  if (!series) return null;

  const raw: Candle[] = Object.entries(series).map(([ts, row]) => ({
    time: Math.floor(new Date(`${ts.replace(" ", "T")}+05:30`).getTime() / 1000), // exchange-local time (IST)
    open: Number(row["1. open"]),
    high: Number(row["2. high"]),
    low: Number(row["3. low"]),
    close: Number(row["4. close"]),
    volume: Number(row["5. volume"]),
  }));
  return buildQuote(sanitizeCandles(raw, historyCandles(granularity)));
}

export const alphaVantage: MarketDataProvider = {
  id: "alphaVantage",
  label: "Alpha Vantage",
  isConfigured,
  fetchCandles,
};
