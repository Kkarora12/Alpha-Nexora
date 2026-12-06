import { MarketDataProvider, ProviderQuote } from "./types";
import { Granularity } from "@/lib/granularity";
import { yahooFinance } from "./yahoo";
import { nseIndia } from "./nseIndia";
import { alphaVantage } from "./alphaVantage";
import { twelveData } from "./twelveData";
import { polygon } from "./polygon";
import { finnhub } from "./finnhub";
import { fmp } from "./fmp";

// ---------------------------------------------------------------------------
// The modular data layer: every provider implements the same MarketDataProvider
// interface (lib/providers/types.ts), so they can be reordered, combined, or
// swapped without touching any other file. app/api/market/quotes/route.ts is
// the only caller of resolveQuote(). Each provider returns candles at
// whichever Granularity is requested -- see each file's header comment for
// its specific endpoint/interval, and types.ts for why a provider should
// return null rather than silently substitute a different candle size.
//
// Ordering here is deliberate, not the brief's listed order: Yahoo Finance
// goes first because it needs no API key, has a verified response shape, and
// is the only provider verified to support both granularities (1h and 5m).
// NSE India is currently disabled (isConfigured() returns false) -- its only
// verified endpoint is daily/EOD data. The rest are paid/keyed providers
// that only activate once you add their key to .env.local, and currently
// only serve the 1h granularity (see each file for why).
// ---------------------------------------------------------------------------

export const PROVIDERS: MarketDataProvider[] = [yahooFinance, nseIndia, alphaVantage, twelveData, polygon, finnhub, fmp];

export function configuredProviders(): MarketDataProvider[] {
  return PROVIDERS.filter((p) => p.isConfigured());
}

export async function resolveQuote(
  ticker: string,
  granularity: Granularity,
  preferredProviderId?: string
): Promise<{ quote: ProviderQuote; providerLabel: string } | null> {
  const chain = preferredProviderId
    ? [...PROVIDERS.filter((p) => p.id === preferredProviderId), ...PROVIDERS.filter((p) => p.id !== preferredProviderId)]
    : PROVIDERS;

  for (const provider of chain) {
    if (!provider.isConfigured()) continue;
    const quote = await provider.fetchCandles(ticker, granularity);
    if (quote) return { quote, providerLabel: provider.label };
  }
  return null;
}

export type { MarketDataProvider, ProviderQuote };
