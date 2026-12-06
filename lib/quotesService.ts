import { Stock } from "@/types";
import { Granularity } from "@/lib/granularity";
import { UNIVERSE, getStock as getMockStock } from "@/lib/mockData";
import { resolveQuote, configuredProviders } from "@/lib/providers";

// ---------------------------------------------------------------------------
// Server-side quote assembly for GET /api/market/quotes.
//
// Three things the route used to lack, all of which matter because every call
// fans out to ~230 upstream requests:
//   1. bounded concurrency (230 simultaneous requests get rate-limited by
//      Yahoo, silently turning most symbols into simulated data),
//   2. a short cache, so page loads / auto-refresh / several open tabs don't
//      each re-fetch the whole universe,
//   3. in-flight de-duplication, so concurrent callers share one fetch.
// Anyone can call a public API route, so this also caps how hard it can be
// used to hammer the upstream provider.
// ---------------------------------------------------------------------------

export type QuotesPayload = {
  stocks: Stock[];
  granularity: Granularity;
  providersConfigured: string[];
  scannedAt: string;
};

const CONCURRENCY = 10;
const TTL_LIVE_MS = 30_000;
const TTL_DEGRADED_MS = 5_000; // nothing resolved live (offline / blocked): retry soon
const BUILD_DEADLINE_MS = 20_000; // after this, remaining symbols use simulated data instead of waiting
const BREAKER_MISSES = 8; // this many misses in a row with zero live hits => upstream is down, stop asking

type CacheEntry = { payload: QuotesPayload; expires: number };
const cache = new Map<Granularity, CacheEntry>();
const inFlight = new Map<Granularity, Promise<QuotesPayload>>();

/** Runs `fn` over `items` with at most `limit` in flight, preserving order. */
export async function mapPool<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

type BuildState = { deadline: number; liveHits: number; missStreak: number };

function upstreamUsable(state: BuildState): boolean {
  if (Date.now() > state.deadline) return false;
  return !(state.liveHits === 0 && state.missStreak >= BREAKER_MISSES);
}

async function buildStock(u: (typeof UNIVERSE)[number], granularity: Granularity, state: BuildState): Promise<Stock> {
  if (u.yahooTicker && upstreamUsable(state)) {
    const resolved = await resolveQuote(u.yahooTicker, granularity);
    if (resolved) {
      state.liveHits++;
      state.missStreak = 0;
    } else {
      state.missStreak++;
    }
    if (resolved) {
      return {
        symbol: u.symbol,
        name: u.name,
        exchange: "NSE",
        ltp: resolved.quote.ltp,
        changePct: resolved.quote.changePct,
        candles: resolved.quote.candles,
        granularity,
        dataSource: "live",
        provider: resolved.providerLabel,
        isIndex: u.isIndex,
      };
    }
  }
  // fallback: mock data at the same granularity
  return (
    getMockStock(u.symbol, granularity) ?? {
      symbol: u.symbol,
      name: u.name,
      exchange: "NSE",
      ltp: u.basePrice,
      changePct: 0,
      candles: [],
      granularity,
      dataSource: "mock",
      provider: "Simulated",
      isIndex: u.isIndex,
    }
  );
}

async function build(granularity: Granularity): Promise<QuotesPayload> {
  const state: BuildState = { deadline: Date.now() + BUILD_DEADLINE_MS, liveHits: 0, missStreak: 0 };
  const stocks = await mapPool(UNIVERSE, CONCURRENCY, (u) => buildStock(u, granularity, state));
  const payload: QuotesPayload = {
    stocks,
    granularity,
    providersConfigured: configuredProviders().map((p) => p.label),
    scannedAt: new Date().toISOString(),
  };
  const anyLive = stocks.some((s) => s.dataSource === "live");
  cache.set(granularity, { payload, expires: Date.now() + (anyLive ? TTL_LIVE_MS : TTL_DEGRADED_MS) });
  return payload;
}

export function getQuotesPayload(granularity: Granularity): Promise<QuotesPayload> {
  const hit = cache.get(granularity);
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.payload);

  const pending = inFlight.get(granularity);
  if (pending) return pending;

  const p = build(granularity).finally(() => inFlight.delete(granularity));
  inFlight.set(granularity, p);
  return p;
}

/** Test hook. */
export function clearQuotesCache() {
  cache.clear();
  inFlight.clear();
}
