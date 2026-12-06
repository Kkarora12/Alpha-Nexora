import { Candle } from "@/types";
import { Granularity, historyCandles } from "@/lib/granularity";
import { MarketDataProvider, ProviderQuote, buildQuote, nseEquityBase, sanitizeCandles } from "./types";
import { fetchJson } from "./http";

// ---------------------------------------------------------------------------
// Twelve Data -- free tier (800 requests/day at time of writing, check
// twelvedata.com for current limits) and has decent NSE coverage. The Yahoo
// ticker is converted here ("RELIANCE.NS" -> symbol RELIANCE, exchange NSE);
// indices are skipped. Set TWELVE_DATA_API_KEY in .env.local to activate.
// interval=1h gives 1-hour candles.
// ---------------------------------------------------------------------------

type TwelveDataResponse = {
  status?: string;
  values?: { datetime: string; open: string; high: string; low: string; close: string; volume: string }[];
};

function isConfigured() {
  return Boolean(process.env.TWELVE_DATA_API_KEY);
}

async function fetchCandles(ticker: string, granularity: Granularity): Promise<ProviderQuote | null> {
  if (granularity !== "1h") return null; // not verified for any other granularity -- see types.ts
  const apiKey = process.env.TWELVE_DATA_API_KEY;
  const symbol = nseEquityBase(ticker);
  if (!apiKey || !symbol) return null;

  const params = new URLSearchParams({ symbol, exchange: "NSE", interval: "1h", outputsize: "400", apikey: apiKey });
  const data = await fetchJson<TwelveDataResponse>(`https://api.twelvedata.com/time_series?${params}`);
  if (!data || data.status === "error" || !data.values) return null;

  const raw: Candle[] = data.values.map((v) => ({
    // datetime is exchange-local ("2025-01-02 09:15:00" in IST) -- parse it as such, not in the server's timezone
    time: Math.floor(new Date(`${v.datetime.replace(" ", "T")}+05:30`).getTime() / 1000),
    open: Number(v.open),
    high: Number(v.high),
    low: Number(v.low),
    close: Number(v.close),
    volume: Number(v.volume),
  }));
  return buildQuote(sanitizeCandles(raw, historyCandles(granularity)));
}

export const twelveData: MarketDataProvider = {
  id: "twelveData",
  label: "Twelve Data",
  isConfigured,
  fetchCandles,
};
