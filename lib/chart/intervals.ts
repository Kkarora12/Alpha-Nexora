import { Candle } from "@/types";
import { IST_OFFSET_SECONDS, istDayKey } from "@/lib/sessions";

// ---------------------------------------------------------------------------
// Chart timeframes. These are independent of the scanner's 1H/5M "granularity":
// charts can show more intervals, fetched one symbol at a time.
// ---------------------------------------------------------------------------

export type ChartInterval = "5m" | "15m" | "1h" | "1D";

export type ChartIntervalConfig = {
  label: string;
  yahooInterval: string;
  yahooRange: string;
  maxCandles: number;
  intraday: boolean;
  /** Which scanner granularity the simulated fallback is derived from. */
  mockBase: "5m" | "1h";
  /** How the simulated fallback aggregates that base into this interval. */
  mockAggregate: "none" | "15m" | "1D";
};

export const CHART_INTERVALS: Record<ChartInterval, ChartIntervalConfig> = {
  "5m": { label: "5m", yahooInterval: "5m", yahooRange: "5d", maxCandles: 600, intraday: true, mockBase: "5m", mockAggregate: "none" },
  "15m": { label: "15m", yahooInterval: "15m", yahooRange: "1mo", maxCandles: 600, intraday: true, mockBase: "5m", mockAggregate: "15m" },
  "1h": { label: "1H", yahooInterval: "60m", yahooRange: "3mo", maxCandles: 500, intraday: true, mockBase: "1h", mockAggregate: "none" },
  "1D": { label: "1D", yahooInterval: "1d", yahooRange: "1y", maxCandles: 300, intraday: false, mockBase: "1h", mockAggregate: "1D" },
};

export const CHART_INTERVAL_ORDER: ChartInterval[] = ["5m", "15m", "1h", "1D"];

export function isChartInterval(value: unknown): value is ChartInterval {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(CHART_INTERVALS, value);
}

/**
 * Merges candles into larger ones. "15m" buckets are aligned to the IST clock
 * (NSE opens at 09:15, a 15-minute boundary); "1D" buckets are IST trading days.
 */
export function aggregateCandles(candles: Candle[], bucket: "15m" | "1D"): Candle[] {
  const keyOf = (t: number) => {
    const day = istDayKey(t);
    if (bucket === "1D") return `${day}`;
    const minutes = Math.floor(((t + IST_OFFSET_SECONDS) % 86400) / 60);
    return `${day}:${Math.floor(minutes / 15)}`;
  };
  const out: Candle[] = [];
  let currentKey = "";
  for (const c of candles) {
    const k = keyOf(c.time);
    const last = out[out.length - 1];
    if (last && k === currentKey) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
      last.volume += c.volume;
    } else {
      out.push({ ...c });
      currentKey = k;
    }
  }
  return out;
}

/** lightweight-charts renders timestamps as UTC; shifting by +5:30 makes its axis show IST. */
export function toChartTime(unixSeconds: number): number {
  return unixSeconds + IST_OFFSET_SECONDS;
}

/** Index of the last candle whose time is <= t, or -1 if t is before the first candle. */
export function barIndexAtOrBefore(candles: { time: number }[], t: number): number {
  let lo = 0;
  let hi = candles.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}
