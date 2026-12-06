import { Candle, HistoricalEdge, Signal, Stock } from "@/types";
import { tradingDaysToCandles } from "./granularity";
import { prefixOf } from "./indicatorCache";
import { changeVsPreviousSession } from "./sessions";

// ---------------------------------------------------------------------------
// HISTORICAL EDGE ENGINE
//
// This is the honest version of "predictive": instead of guessing the
// future, it walks each stock's own price history candle by candle, re-runs
// the exact same signal logic used live (via the SignalGenerator passed in
// -- see lib/marketApi.ts's aiStrategySignalGenerator/indicatorVoteSignalGenerator)
// as if scanning "as of" that candle, and checks what actually happened
// afterward.
//
// Every duration here is expressed in CANDLES, not a fixed unit of time --
// a candle might be a 1-hour bar or a 5-minute bar (see lib/granularity.ts).
// "horizonCandles: 30" on 1h candles means ~5 trading days; the same 30 on
// 5m candles means about 24 minutes. Always interpret a candle count
// relative to the Stock's own `granularity` field.
//
// Critically: at each simulated candle i, the generator only ever sees
// candles[0..i] -- never future data -- so this can't cheat by looking
// ahead. The result is a real, empirically-measured hit rate and average
// return for "this exact setup, on this stock, over the available
// history" -- not a forecast, but a grounded historical base rate.
//
// Limitations (see README "Known limitations"):
//   - Only as good as the history available (a few months of candles here)
//   - Past frequency of a setup working is not a guarantee it keeps working
// ---------------------------------------------------------------------------

export type BacktestableSignal = {
  signal: Signal;
  entry: number;
  stopLoss: number;
  target: number;
  horizonCandles: number;
};

/**
 * `warmup` (candles) lets a generator say how much history it really needs. The default (200+) is sized for the
 * slowest indicator in the app (200-period SMA); engines that need far less (Trend Rider ~70, Breakout Blitz
 * lookback + 30) set it lower, which gives the backtest many more candles to find setups in -- on 1h data the
 * default alone leaves under half of the history testable.
 */
export type SignalGenerator = ((asOfStock: Stock) => BacktestableSignal | null) & {
  warmup?: number;
  /**
   * Optional fast path for generators whose signals are issued on identifiable candles (the lifecycle engines):
   * the candle indices where a signal may be issued. The backtest then only asks the generator at those candles
   * instead of at every candle, which gives identical results (a generator returns null elsewhere) far faster.
   */
  candidates?: (stock: Stock) => number[];
};

// The longest lookback used anywhere in this app is the 200-period SMA
// (MA_CROSS indicator), so warmup needs at least that many candles before
// indicators are considered stable -- plus some buffer. Expressed as
// max(200, ~10 trading days) so it's never shorter than that longest
// lookback, on either granularity.
function warmupCandles(stock: Stock, generator?: SignalGenerator): number {
  if (generator?.warmup) return Math.max(40, Math.round(generator.warmup));
  return Math.max(200, tradingDaysToCandles(stock.granularity, 10));
}

function simulateForward(
  candles: Candle[],
  entryIndex: number,
  signal: Signal,
  entry: number,
  stopLoss: number,
  target: number,
  horizonCandles: number
): { win: boolean; returnPct: number; exitIndex: number } {
  const end = Math.min(entryIndex + horizonCandles, candles.length - 1);

  for (let d = entryIndex + 1; d <= end; d++) {
    const c = candles[d];
    if (signal === "BUY") {
      if (c.low <= stopLoss) return { win: false, returnPct: ((stopLoss - entry) / entry) * 100, exitIndex: d };
      if (c.high >= target) return { win: true, returnPct: ((target - entry) / entry) * 100, exitIndex: d };
    } else {
      if (c.high >= stopLoss) return { win: false, returnPct: ((entry - stopLoss) / entry) * 100, exitIndex: d };
      if (c.low <= target) return { win: true, returnPct: ((entry - target) / entry) * 100, exitIndex: d };
    }
  }

  // Neither target nor stop was touched within the horizon -- classify by
  // the raw close-to-close return instead of leaving it untested.
  const finalClose = candles[end].close;
  const rawReturn = signal === "BUY" ? ((finalClose - entry) / entry) * 100 : ((entry - finalClose) / entry) * 100;
  return { win: rawReturn > 0, returnPct: rawReturn, exitIndex: end };
}

function backtestOneStock(stock: Stock, generator: SignalGenerator) {
  let occurrences = 0;
  let wins = 0;
  let totalReturn = 0;
  let lastHorizon = 30;
  const warmup = warmupCandles(stock, generator);

  // Trades don't overlap: once a signal fires at candle i, the next check
  // starts the candle AFTER that trade exits (hit target, hit stop, or
  // timed out). Checking every single candle independently without this
  // would count a long stretch of "still in an uptrend" candles as that
  // many separate trades, even though you can't realistically hold that
  // many overlapping positions in the same stock.
  const asOfStock = (i: number): Stock => {
    // changePct must be recomputed for this point in time: carrying over the
    // live stock's value would leak today's direction into every past step.
    const asOfCandles = prefixOf(stock.candles, i + 1);
    const asOfPrice = stock.candles[i].close;
    return { ...stock, candles: asOfCandles, ltp: asOfPrice, changePct: changeVsPreviousSession(asOfCandles, asOfPrice) };
  };

  // Returns the candle to resume scanning from, or -1 when there is no forward data left to test fairly.
  const tryAt = (i: number): number => {
    const gen = generator(asOfStock(i));
    if (!gen) return i + 1;
    if (i + gen.horizonCandles >= stock.candles.length) return -1;
    const { win, returnPct, exitIndex } = simulateForward(stock.candles, i, gen.signal, gen.entry, gen.stopLoss, gen.target, gen.horizonCandles);
    occurrences++;
    if (win) wins++;
    totalReturn += returnPct;
    lastHorizon = gen.horizonCandles;
    return exitIndex + 1; // skip past this trade instead of re-entering on the very next candle
  };

  const candidates = generator.candidates?.(stock);
  if (candidates) {
    let next = warmup;
    for (const i of candidates) {
      if (i < next) continue;
      if (i >= stock.candles.length - 1) break;
      const resume = tryAt(i);
      if (resume < 0) break;
      next = Math.max(next, resume);
    }
  } else {
    let i = warmup;
    while (i < stock.candles.length - 1) {
      const resume = tryAt(i);
      if (resume < 0) break;
      i = resume;
    }
  }

  return { occurrences, wins, totalReturn, horizonCandles: lastHorizon };
}

/** Backtests one stock's own candle history -- see lib/marketApi.ts callers for why this isn't pooled across the universe. */
export function computeHistoricalEdge(universe: Stock[], generator: SignalGenerator): HistoricalEdge {
  let occurrences = 0;
  let wins = 0;
  let totalReturn = 0;
  let horizonCandles = 30;

  for (const stock of universe) {
    if (stock.candles.length < warmupCandles(stock, generator) + 5) continue;
    const r = backtestOneStock(stock, generator);
    occurrences += r.occurrences;
    wins += r.wins;
    totalReturn += r.totalReturn;
    if (r.occurrences > 0) horizonCandles = r.horizonCandles;
  }

  return {
    occurrences,
    hitRate: occurrences ? Math.round((wins / occurrences) * 1000) / 10 : 0,
    avgReturnPct: occurrences ? Math.round((totalReturn / occurrences) * 100) / 100 : 0,
    horizonCandles,
  };
}
