// ---------------------------------------------------------------------------
// GRANULARITY CONFIG
//
// Single source of truth for "how big is one candle." Everything that used
// to assume 1-hour candles (lookback windows, volatility thresholds,
// stop/target distances, mock data generation, provider fetch params) now
// derives its numbers from here instead of hardcoding them -- so adding a
// new granularity later means adding one entry here, not hunting through
// the whole codebase again.
// ---------------------------------------------------------------------------

export type Granularity = "1h" | "5m";

export type GranularityConfig = {
  id: Granularity;
  label: string;
  shortLabel: string;
  description: string;
  /** How many candles a full NSE trading session (9:15am-3:30pm) produces. */
  candlesPerDay: number;
  candleMinutes: number;
  /** Per-candle mock-data volatility, as a fraction of price (smaller candles move less). */
  mockVolFraction: number;
  mockDriftFraction: number;
  /** ATR-as-%-of-price threshold for the "elevated volatility" indicator vote. */
  atrElevatedPct: number;
  /** Stop-loss / target distances used by signal generation, as fractions of entry price. */
  stopLossPct: number;
  targetPct: number;
  /** How many trading days of mock candles to generate / how deep live fetches go. */
  historyTradingDays: number;
  yahoo: { interval: string; range: string };
};

export const GRANULARITIES: Record<Granularity, GranularityConfig> = {
  "1h": {
    id: "1h",
    label: "1 Hour — Swing",
    shortLabel: "1H",
    description: "Hourly candles. Best for setups that play out over days to weeks.",
    candlesPerDay: 6,
    candleMinutes: 60,
    mockVolFraction: 0.006,
    mockDriftFraction: 0.00015,
    atrElevatedPct: 0.9,
    stopLossPct: 0.015,
    targetPct: 0.025,
    historyTradingDays: 64, // ~3 months, matches Yahoo's practical 60m-candle range
    yahoo: { interval: "60m", range: "3mo" },
  },
  "5m": {
    id: "5m",
    label: "5 Minute — Scalp",
    shortLabel: "5M",
    description:
      "Five-minute candles with tighter, scalp-tuned thresholds. Reacts faster but produces more false starts -- see README before relying on this.",
    candlesPerDay: 75, // 9:15am-3:30pm = 375 minutes / 5
    candleMinutes: 5,
    // sqrt(12) smaller than the 1h figures, since a 5-min bar covers 1/12th
    // the time of an hourly one and volatility scales roughly with sqrt(time)
    mockVolFraction: 0.0017,
    mockDriftFraction: 0.000043,
    atrElevatedPct: 0.35,
    stopLossPct: 0.004,
    targetPct: 0.008,
    historyTradingDays: 30, // 30d × 75 candles/day = 2250 candles -- enough for all indicators (including 200-period SMA) while keeping mock generation fast
    yahoo: { interval: "5m", range: "60d" },
  },
};

export function defaultGranularity(): Granularity {
  return "1h";
}

/** Converts a "roughly N trading days" duration into a candle count for this granularity. */
export function tradingDaysToCandles(granularity: Granularity, days: number): number {
  return Math.max(1, Math.round(GRANULARITIES[granularity].candlesPerDay * days));
}

/** How many of the most recent candles the app keeps per symbol (mock depth == live depth). */
export function historyCandles(granularity: Granularity): number {
  return tradingDaysToCandles(granularity, GRANULARITIES[granularity].historyTradingDays);
}

/** Converts a candle count back into an approximate, human-readable duration. */
export function candlesToDurationLabel(granularity: Granularity, candles: number): string {
  const cfg = GRANULARITIES[granularity];
  const totalMinutes = candles * cfg.candleMinutes;
  const tradingDays = totalMinutes / (cfg.candlesPerDay * cfg.candleMinutes);
  if (tradingDays >= 1) {
    const rounded = Math.round(tradingDays * 10) / 10;
    return `~${rounded} trading day${rounded !== 1 ? "s" : ""}`;
  }
  const hours = totalMinutes / 60;
  if (hours >= 1) return `~${Math.round(hours * 10) / 10} hour${hours !== 1 ? "s" : ""}`;
  return `~${totalMinutes} minute${totalMinutes !== 1 ? "s" : ""}`;
}
