import { Candle } from "@/types";
import { Granularity, historyCandles } from "@/lib/granularity";
import { MarketDataProvider, ProviderQuote, buildQuote, sanitizeCandles } from "./types";
import { fetchJson } from "./http";

// ---------------------------------------------------------------------------
// Financial Modeling Prep -- optional. Needs an API key; accepts the same
// "X.NS" / "^INDEX" tickers as Yahoo. Set FMP_API_KEY in .env.local to
// activate. The hourly endpoint (historical-chart/1hour) returns a plain
// array, newest first. NOTE: its timestamps have no timezone marker and are
// parsed as UTC here; if your FMP plan returns exchange-local times, session
// boundaries (VWAP resets, daily change) will be off by the offset.
// ---------------------------------------------------------------------------

type FMPHourlyRow = { date: string; open: number; high: number; low: number; close: number; volume: number };

function isConfigured() {
  return Boolean(process.env.FMP_API_KEY);
}

async function fetchCandles(ticker: string, granularity: Granularity): Promise<ProviderQuote | null> {
  if (granularity !== "1h") return null; // not verified for any other granularity -- see types.ts
  const apiKey = process.env.FMP_API_KEY;
  if (!apiKey) return null;

  const url = `https://financialmodelingprep.com/api/v3/historical-chart/1hour/${encodeURIComponent(ticker)}?apikey=${apiKey}`;
  const data = await fetchJson<FMPHourlyRow[]>(url);
  if (!Array.isArray(data)) return null;

  const raw: Candle[] = data.map((r) => ({
    time: Math.floor(new Date(`${r.date.replace(" ", "T")}Z`).getTime() / 1000),
    open: r.open,
    high: r.high,
    low: r.low,
    close: r.close,
    volume: r.volume,
  }));
  return buildQuote(sanitizeCandles(raw, historyCandles(granularity)));
}

export const fmp: MarketDataProvider = {
  id: "fmp",
  label: "FMP",
  isConfigured,
  fetchCandles,
};
