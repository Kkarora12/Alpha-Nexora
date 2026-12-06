import { Candle } from "@/types";
import {
  sma,
  ema,
  rsi,
  macd,
  bollinger,
  vwap,
  supertrend,
  atr,
  adx,
  rateOfChange,
} from "./indicators";

// ---------------------------------------------------------------------------
// INDICATOR SERIES CACHE
//
// Every indicator in lib/indicators.ts is *causal*: the value at index i only
// depends on candles[0..i]. That means the value an indicator produces at the
// LAST element of the prefix candles[0..i] is exactly element i of the same
// indicator computed once over the full series.
//
// The historical-edge backtest (lib/historicalEdge.ts) used to exploit none of
// that: it re-ran every indicator from scratch on each growing prefix, which
// is O(n^2) per stock and froze the browser for seconds in 5m mode. Here each
// indicator is computed ONCE per underlying candle array and prefixes are
// served as zero-copy typed-array views (`subarray`), so a prefix read is O(1)
// and the results are bit-for-bit identical to the old per-prefix recompute.
//
// Contract: candle arrays are treated as immutable (nothing in this app
// mutates them). Slices created with `prefixOf()` remember which array they
// are a prefix of; any other array is treated as its own base.
// ---------------------------------------------------------------------------

export type NumSeries = ArrayLike<number>;

type View = { base: Candle[]; len: number };

const views = new WeakMap<Candle[], View>();
const store = new WeakMap<Candle[], Map<string, unknown>>();

function resolve(candles: Candle[]): View {
  return views.get(candles) ?? { base: candles, len: candles.length };
}

/**
 * `candles.slice(0, len)` that remembers it is a prefix of the same series, so
 * indicator lookups on the slice hit the cache of the full array.
 */
export function prefixOf(candles: Candle[], len: number): Candle[] {
  const { base } = resolve(candles);
  const slice = candles.slice(0, len);
  views.set(slice, { base, len: slice.length });
  return slice;
}

function memo<T>(base: Candle[], key: string, compute: () => T): T {
  let m = store.get(base);
  if (!m) {
    m = new Map();
    store.set(base, m);
  }
  if (m.has(key)) return m.get(key) as T;
  const value = compute();
  m.set(key, value);
  return value;
}

/**
 * Memoise an arbitrary whole-series computation on the BASE array of `candles` and tell the caller
 * how long the requested prefix is. Because every computation passed in must be causal (entry i only
 * depends on candles[0..i]), `value[len - 1]` is exactly what a fresh run on the prefix would give --
 * which is also what guarantees a historical signal never changes when new candles arrive.
 */
export function seriesMemo<T>(candles: Candle[], key: string, compute: (base: Candle[]) => T): { value: T; len: number } {
  const { base, len } = resolve(candles);
  return { value: memo(base, key, () => compute(base)), len };
}

/** The raw base array a prefix slice came from (the array itself if it is not a slice). */
export function baseOf(candles: Candle[]): Candle[] {
  return resolve(candles).base;
}

function view(full: Float64Array, len: number): Float64Array {
  return len === full.length ? full : full.subarray(0, len);
}

function numSeries(candles: Candle[], key: string, compute: (base: Candle[]) => number[]): Float64Array {
  const { base, len } = resolve(candles);
  return view(memo(base, key, () => Float64Array.from(compute(base))), len);
}

/** Plain number[] of closes for a base array -- what the original indicator functions are written against. */
function baseCloses(base: Candle[]): number[] {
  return memo(base, "closeArr", () => base.map((c) => c.close));
}

export function closesOf(candles: Candle[]): Float64Array {
  return numSeries(candles, "close", (b) => baseCloses(b));
}

export function smaSeries(candles: Candle[], period: number): Float64Array {
  return numSeries(candles, `sma:${period}`, (b) => sma(baseCloses(b), period));
}

export function emaSeries(candles: Candle[], period: number): Float64Array {
  return numSeries(candles, `ema:${period}`, (b) => ema(baseCloses(b), period));
}

export function rsiSeries(candles: Candle[], period = 14): Float64Array {
  return numSeries(candles, `rsi:${period}`, (b) => rsi(baseCloses(b), period));
}

export function rocSeries(candles: Candle[], period: number): Float64Array {
  return numSeries(candles, `roc:${period}`, (b) => rateOfChange(baseCloses(b), period));
}

export function atrSeries(candles: Candle[], period = 14): Float64Array {
  return numSeries(candles, `atr:${period}`, (b) => atr(b, period));
}

export function vwapSeries(candles: Candle[]): Float64Array {
  return numSeries(candles, "vwap", (b) => vwap(b));
}

/** 1 = Supertrend UP, 0 = DOWN, per candle. */
export function supertrendUpSeries(candles: Candle[]): Uint8Array {
  const { base, len } = resolve(candles);
  const full = memo(base, "supertrend", () => Uint8Array.from(supertrend(base), (t) => (t === "UP" ? 1 : 0)));
  return len === full.length ? full : full.subarray(0, len);
}

export function macdSeries(candles: Candle[]) {
  const { base, len } = resolve(candles);
  const full = memo(base, "macd", () => {
    const m = macd(baseCloses(base));
    return {
      macdLine: Float64Array.from(m.macdLine),
      signalLine: Float64Array.from(m.signalLine),
      histogram: Float64Array.from(m.histogram),
    };
  });
  return {
    macdLine: view(full.macdLine, len),
    signalLine: view(full.signalLine, len),
    histogram: view(full.histogram, len),
  };
}

export function bollingerSeries(candles: Candle[]) {
  const { base, len } = resolve(candles);
  const full = memo(base, "bollinger", () => {
    const b = bollinger(baseCloses(base));
    return { upper: Float64Array.from(b.upper), mid: Float64Array.from(b.mid), lower: Float64Array.from(b.lower) };
  });
  return { upper: view(full.upper, len), mid: view(full.mid, len), lower: view(full.lower, len) };
}

export function adxSeries(candles: Candle[]) {
  const { base, len } = resolve(candles);
  const full = memo(base, "adx", () => {
    const a = adx(base);
    return { adx: Float64Array.from(a.adx), plusDI: Float64Array.from(a.plusDI), minusDI: Float64Array.from(a.minusDI) };
  });
  return { adx: view(full.adx, len), plusDI: view(full.plusDI, len), minusDI: view(full.minusDI, len) };
}

// ---- window helpers used by the breakout detector (lib/breakout/analyze.ts) ----

/** Highest high over the `window` candles ending at each index (window clamped at the start). O(n). */
export function rollingHighSeries(candles: Candle[], window: number): Float64Array {
  return numSeries(candles, `rhigh:${window}`, (b) => rolling(b, window, (c) => c.high, true));
}

/** Lowest low over the `window` candles ending at each index (window clamped at the start). O(n). */
export function rollingLowSeries(candles: Candle[], window: number): Float64Array {
  return numSeries(candles, `rlow:${window}`, (b) => rolling(b, window, (c) => c.low, false));
}

/** Running total of volume: cum[i] = sum of volume[0..i]. Any window's volume is a difference of two entries. */
export function cumVolumeSeries(candles: Candle[]): Float64Array {
  return numSeries(candles, "cumvol", (b) => {
    const out = new Array<number>(b.length);
    let sum = 0;
    for (let i = 0; i < b.length; i++) {
      sum += b[i].volume;
      out[i] = sum;
    }
    return out;
  });
}

// monotonic-deque sliding window extreme
function rolling(base: Candle[], window: number, pick: (c: Candle) => number, wantMax: boolean): number[] {
  const out = new Array<number>(base.length);
  const dq: number[] = []; // indices; values are monotonic
  let head = 0;
  for (let i = 0; i < base.length; i++) {
    const v = pick(base[i]);
    while (dq.length > head && (wantMax ? pick(base[dq[dq.length - 1]]) <= v : pick(base[dq[dq.length - 1]]) >= v)) dq.pop();
    dq.push(i);
    while (dq[head] <= i - window) head++;
    out[i] = pick(base[dq[head]]);
  }
  return out;
}
