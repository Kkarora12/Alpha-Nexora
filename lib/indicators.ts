import { Candle } from "@/types";
import { istDayKey } from "./sessions";

// ---------------------------------------------------------------------------
// Real indicator math -- operates on whatever OHLCV series it's given,
// whether that's mock candles (lib/mockData.ts) or live candles from a
// broker/market-data API. Nothing here is a placeholder; swapping the data
// source requires zero changes to this file.
// ---------------------------------------------------------------------------

export function sma(values: number[], period: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < period - 1) {
      out.push(NaN);
      continue;
    }
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += values[j];
    out.push(sum / period);
  }
  return out;
}

export function ema(values: number[], period: number): number[] {
  const out: number[] = [];
  const k = 2 / (period + 1);
  let prev: number | null = null;
  for (let i = 0; i < values.length; i++) {
    if (prev === null) {
      prev = values[i];
    } else {
      prev = values[i] * k + prev * (1 - k);
    }
    out.push(prev);
  }
  return out;
}

export function rsi(closes: number[], period = 14): number[] {
  const out: number[] = new Array(closes.length).fill(NaN);
  let gains = 0;
  let losses = 0;
  for (let i = 1; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    const gain = Math.max(change, 0);
    const loss = Math.max(-change, 0);
    if (i <= period) {
      gains += gain;
      losses += loss;
      if (i === period) {
        const rs = gains / period / (losses / period || 1e-9);
        out[i] = 100 - 100 / (1 + rs);
      }
    } else {
      gains = (gains * (period - 1) + gain) / period;
      losses = (losses * (period - 1) + loss) / period;
      const rs = gains / (losses || 1e-9);
      out[i] = 100 - 100 / (1 + rs);
    }
  }
  return out;
}

export function macd(closes: number[], fast = 12, slow = 26, signalPeriod = 9) {
  const emaFast = ema(closes, fast);
  const emaSlow = ema(closes, slow);
  const macdLine = closes.map((_, i) => emaFast[i] - emaSlow[i]);
  const signalLine = ema(macdLine, signalPeriod);
  const histogram = macdLine.map((v, i) => v - signalLine[i]);
  return { macdLine, signalLine, histogram };
}

export function bollinger(closes: number[], period = 20, mult = 2) {
  const mid = sma(closes, period);
  const upper: number[] = [];
  const lower: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    if (i < period - 1) {
      upper.push(NaN);
      lower.push(NaN);
      continue;
    }
    const slice = closes.slice(i - period + 1, i + 1);
    const mean = mid[i];
    const variance = slice.reduce((a, v) => a + (v - mean) ** 2, 0) / period;
    const sd = Math.sqrt(variance);
    upper.push(mean + mult * sd);
    lower.push(mean - mult * sd);
  }
  return { upper, mid, lower };
}

/**
 * Session-anchored VWAP: cumulative sums reset at the start of each IST trading
 * day (VWAP is a per-session measure). Returns NaN while no volume has traded
 * in the session -- e.g. indices, which report 0 volume -- so callers can treat
 * it as "unavailable" instead of comparing price against a bogus 0.
 */
export function vwap(candles: Candle[]): number[] {
  let cumPV = 0;
  let cumVol = 0;
  let day = NaN;
  return candles.map((c) => {
    const d = istDayKey(c.time);
    if (d !== day) {
      day = d;
      cumPV = 0;
      cumVol = 0;
    }
    const typical = (c.high + c.low + c.close) / 3;
    cumPV += typical * c.volume;
    cumVol += c.volume;
    return cumVol > 0 ? cumPV / cumVol : NaN;
  });
}

export function supertrend(candles: Candle[], period = 10, multiplier = 3) {
  const trs: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (i === 0) {
      trs.push(candles[i].high - candles[i].low);
      continue;
    }
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose)));
  }
  const atr = sma(trs, period);
  const trend: ("UP" | "DOWN")[] = [];
  let prevUpper = 0;
  let prevLower = 0;
  let isUp = true;
  for (let i = 0; i < candles.length; i++) {
    const mid = (candles[i].high + candles[i].low) / 2;
    const basicUpper = mid + multiplier * (atr[i] || 0);
    const basicLower = mid - multiplier * (atr[i] || 0);
    const finalUpper = i === 0 ? basicUpper : (basicUpper < prevUpper || candles[i - 1].close > prevUpper ? basicUpper : prevUpper);
    const finalLower = i === 0 ? basicLower : (basicLower > prevLower || candles[i - 1].close < prevLower ? basicLower : prevLower);
    if (candles[i].close > finalUpper) isUp = true;
    else if (candles[i].close < finalLower) isUp = false;
    trend.push(isUp ? "UP" : "DOWN");
    prevUpper = finalUpper;
    prevLower = finalLower;
  }
  return trend;
}

// Default lookback windows below (120, 180, 60 candles) are calibrated for
// 1-hour candles at ~6 bars/NSE trading session, so they cover roughly the
// same real-world span (~20 trading days, ~30 days, ~10 days respectively)
// that the original daily-bar versions of these functions covered with
// smaller candle counts (20, 30, 10). Named-indicator periods elsewhere in
// this file (RSI 14, MACD 12/26/9, EMA/SMA periods, ADX/ATR 14, Bollinger
// 20, Supertrend 10) are deliberately NOT rescaled -- by convention those
// just mean "N bars of whatever chart you're on," same as any platform.

/**
 * High/low of the `lookback` candles BEFORE the latest one (the latest candle
 * itself is excluded so a breakout is measured against prior range). If there
 * are fewer candles than `lookback + 1`, it uses everything before the latest.
 * Plain loop on purpose: this runs on every backtest step, so it must not
 * allocate (slice/map/spread) -- see lib/indicatorCache.ts.
 */
export function priorRange(candles: Candle[], lookback: number): { high: number; low: number } {
  let high = -Infinity;
  let low = Infinity;
  for (let i = Math.max(0, candles.length - 1 - lookback); i < candles.length - 1; i++) {
    if (candles[i].high > high) high = candles[i].high;
    if (candles[i].low < low) low = candles[i].low;
  }
  return { high, low };
}

export function detectBreakout(candles: Candle[], lookback = 120): boolean {
  if (candles.length < lookback + 1) return false;
  return candles[candles.length - 1].close > priorRange(candles, lookback).high;
}

export function detectVolumeSpike(candles: Candle[], lookback = 120, factor = 1.8): boolean {
  if (candles.length < lookback + 1) return false;
  let sum = 0;
  for (let i = candles.length - 1 - lookback; i < candles.length - 1; i++) sum += candles[i].volume;
  return candles[candles.length - 1].volume > (sum / lookback) * factor;
}

/** Highest high / lowest low over the last `lookback` candles (including the latest). */
export function supportResistance(candles: Candle[], lookback = 180) {
  let resistance = -Infinity;
  let support = Infinity;
  for (let i = Math.max(0, candles.length - lookback); i < candles.length; i++) {
    if (candles[i].high > resistance) resistance = candles[i].high;
    if (candles[i].low < support) support = candles[i].low;
  }
  return { support, resistance };
}

function trueRanges(candles: Candle[]): number[] {
  return candles.map((c, i) => {
    if (i === 0) return c.high - c.low;
    const prevClose = candles[i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
  });
}

export function atr(candles: Candle[], period = 14): number[] {
  return sma(trueRanges(candles), period);
}

// Average Directional Index, with +DI/-DI computed via Wilder's smoothing.
export function adx(candles: Candle[], period = 14): { adx: number[]; plusDI: number[]; minusDI: number[] } {
  const len = candles.length;
  const plusDM: number[] = new Array(len).fill(0);
  const minusDM: number[] = new Array(len).fill(0);
  const tr = trueRanges(candles);

  for (let i = 1; i < len; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;
    plusDM[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDM[i] = downMove > upMove && downMove > 0 ? downMove : 0;
  }

  const smoothTR = wilderSmooth(tr, period);
  const smoothPlusDM = wilderSmooth(plusDM, period);
  const smoothMinusDM = wilderSmooth(minusDM, period);

  const plusDI = smoothPlusDM.map((v, i) => (smoothTR[i] ? (100 * v) / smoothTR[i] : 0));
  const minusDI = smoothMinusDM.map((v, i) => (smoothTR[i] ? (100 * v) / smoothTR[i] : 0));
  const dx = plusDI.map((p, i) => {
    const sum = p + minusDI[i];
    return sum ? (100 * Math.abs(p - minusDI[i])) / sum : 0;
  });

  return { adx: sma(dx, period), plusDI, minusDI };
}

function wilderSmooth(values: number[], period: number): number[] {
  const out: number[] = new Array(values.length).fill(0);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    if (i < period) {
      sum += values[i];
      out[i] = i === period - 1 ? sum : NaN;
    } else {
      out[i] = out[i - 1] - out[i - 1] / period + values[i];
    }
  }
  return out;
}

// Rate of change over `period` candles, as a percentage. Used as the
// "Momentum" filter.
export function rateOfChange(closes: number[], period = 60): number[] {
  return closes.map((c, i) => (i < period ? NaN : ((c - closes[i - period]) / closes[i - period]) * 100));
}

// Compares the latest candle's open against the prior candle's close to
// classify a gap up/down, as a percentage.
export function detectGap(candles: Candle[]): { gapPct: number; direction: "UP" | "DOWN" | "NONE" } {
  if (candles.length < 2) return { gapPct: 0, direction: "NONE" };
  const last = candles[candles.length - 1];
  const prevClose = candles[candles.length - 2].close;
  const gapPct = ((last.open - prevClose) / prevClose) * 100;
  if (gapPct > 0.3) return { gapPct: round(gapPct), direction: "UP" };
  if (gapPct < -0.3) return { gapPct: round(gapPct), direction: "DOWN" };
  return { gapPct: round(gapPct), direction: "NONE" };
}

function round(n: number) {
  return Math.round(n * 100) / 100;
}
