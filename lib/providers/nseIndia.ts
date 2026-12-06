import { MarketDataProvider, ProviderQuote } from "./types";

// ---------------------------------------------------------------------------
// NSE India's own (undocumented) API. DISABLED for now -- this app moved to
// 1-hour/5-minute candles, and the only NSE endpoint previously wired here
// (api/historical/cm/equity) is end-of-day/daily data only. There's no
// verified NSE intraday-history endpoint backing this provider yet, and
// silently returning daily candles while every other provider returns
// intraday ones would corrupt the indicator/backtest math without anyone
// noticing (different candle granularity mixed into the same series).
//
// isConfigured() returns false so this provider is skipped entirely by the
// chain in index.ts. To bring it back: find/verify a real NSE intraday
// candle endpoint, implement fetchCandles() against it for the requested
// granularity, and flip isConfigured() back to a real check.
// ---------------------------------------------------------------------------

async function fetchCandles(): Promise<ProviderQuote | null> {
  return null;
}

export const nseIndia: MarketDataProvider = {
  id: "nseIndia",
  label: "NSE India",
  isConfigured: () => false, // disabled -- see comment above
  fetchCandles,
};
