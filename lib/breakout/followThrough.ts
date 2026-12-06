import type { Candle } from "@/types";
import { BreakoutOptions, listBreakoutSignals } from "./analyze";

// ---------------------------------------------------------------------------
// Historical follow-through for pre-breakout setups: "the last N times THIS stock
// showed a pre-breakout setup, how often did it actually close beyond the level
// within the next few days?" It reads the detector's own signal history (each
// signal is created from candles up to its creation candle only -- never looking
// ahead), and only judges setups whose outcome window has fully elapsed.
// ---------------------------------------------------------------------------

export type BreakDelay = { median: number; p25: number; p75: number; samples: number };

export type FollowThrough = {
  /** how long (in candles) the setups that DID break out took to do so; undefined with fewer than 3 such cases */
  delay?: BreakDelay;
  /** the same statistic summed over every stock in the scan (a bigger sample than one stock's own history) */
  pooled?: { occurrences: number; brokeOut: number; rate: number; stocks: number; delay?: BreakDelay };
  occurrences: number;
  brokeOut: number;
  /** 0-100 */
  rate: number;
  horizonCandles: number;
};

const HORIZON_DAYS = 3;

const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * q)))];

export function delayStats(delays: number[]): BreakDelay | undefined {
  if (delays.length < 3) return undefined;
  const s = [...delays].sort((a, b) => a - b);
  return { median: quantile(s, 0.5), p25: quantile(s, 0.25), p75: quantile(s, 0.75), samples: s.length };
}

/** Raw per-setup outcomes (used both for one stock and for pooling across the universe). */
export function preBreakoutOutcomes(candles: Candle[], opts: BreakoutOptions): { occurrences: number; delays: number[]; horizon: number } {
  const d = Math.max(1, Math.round(opts.candlesPerDay));
  const horizon = Math.max(3, d * HORIZON_DAYS);
  const n = candles.length;
  let occurrences = 0;
  const delays: number[] = [];
  for (const sig of listBreakoutSignals(candles, opts)) {
    if (!sig.startedAsPre || sig.createdIdx + horizon > n - 1) continue; // only setups seen coiling, with a fully elapsed outcome window
    occurrences++;
    for (let j = sig.createdIdx + 1; j <= sig.createdIdx + horizon; j++) {
      if (sig.direction * candles[j].close > sig.direction * sig.level) {
        delays.push(j - sig.createdIdx);
        break;
      }
    }
  }
  return { occurrences, delays, horizon };
}

export function preBreakoutFollowThrough(candles: Candle[], opts: BreakoutOptions): FollowThrough | null {
  const { occurrences, delays, horizon } = preBreakoutOutcomes(candles, opts);
  if (occurrences === 0) return null;
  return { occurrences, brokeOut: delays.length, rate: Math.round((delays.length / occurrences) * 100), horizonCandles: horizon, delay: delayStats(delays) };
}

/** The same statistic over many stocks at once. */
export function pooledFollowThrough(all: { candles: Candle[] }[], opts: BreakoutOptions): NonNullable<FollowThrough["pooled"]> | null {
  let occurrences = 0;
  let stocks = 0;
  const delays: number[] = [];
  for (const s of all) {
    const o = preBreakoutOutcomes(s.candles, opts);
    if (o.occurrences === 0) continue;
    stocks++;
    occurrences += o.occurrences;
    delays.push(...o.delays);
  }
  if (occurrences === 0) return null;
  return { occurrences, brokeOut: delays.length, rate: Math.round((delays.length / occurrences) * 100), stocks, delay: delayStats(delays) };
}
