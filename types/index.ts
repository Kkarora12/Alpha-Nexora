import { Granularity } from "@/lib/granularity";
import { MarketRegime } from "@/lib/signalQuality";

// ---------------------------------------------------------------------------
// Shared domain types for the Market Scanner.
// ---------------------------------------------------------------------------

export type Candle = {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type Signal = "BUY" | "SELL" | "WATCH";

export type Stock = {
  symbol: string;
  name: string;
  exchange: "NSE" | "BSE";
  ltp: number;
  changePct: number;
  candles: Candle[];
  granularity: Granularity; // which candle size `candles` is expressed in -- never mix
  dataSource: "live" | "mock";
  provider?: string; // which data provider served this quote, e.g. "Yahoo Finance"
  isIndex?: boolean; // true for Nifty 50 / sectoral indices, vs an individual company
};

export type IndicatorKey =
  | "RSI"
  | "MACD"
  | "EMA_CROSS"
  | "SMA_CROSS"
  | "SUPERTREND"
  | "VWAP"
  | "BOLLINGER"
  | "ATR"
  | "ADX"
  | "MA_CROSS"
  | "VOLUME_SPIKE"
  | "PRICE_ACTION"
  | "SUPPORT_RESISTANCE"
  | "BREAKOUT"
  | "GAP"
  | "MOMENTUM"
  | "TREND_STRENGTH";

export type AIStrategyKey = "TREND_RIDER" | "BREAKOUT_BLITZ" | "TREND_INVERTER";

export type Timeframe = "Intraday" | "Swing" | "Positional";

export type HistoricalEdge = {
  occurrences: number;
  hitRate: number; // 0-100
  avgReturnPct: number;
  horizonCandles: number;
  /** the same backtest summed over EVERY stock in the scan: a much bigger sample than one stock's own history */
  pooled?: { occurrences: number; hitRate: number; avgReturnPct: number; stocks: number };
};

import type { BreakoutAnalysis } from "@/lib/breakout/analyze";
import type { FollowThrough } from "@/lib/breakout/followThrough";
import type { TrendAnalysis } from "@/lib/trend/rider";

/** Trend Rider classification: the kind of trend opportunity plus its fixed trade plan. */
export type TrendInfo = TrendAnalysis;

/** Breakout classification plus, for pre-breakouts, how this stock's own past setups played out. */
import type { BreakoutTiming } from "@/lib/breakout/timing";
export type BreakoutInfo = BreakoutAnalysis & { followThrough?: FollowThrough | null; timing?: BreakoutTiming };

export type ScanResult = {
  stock: Stock;
  signal: Signal;
  entry: number;
  stopLoss: number;
  target: number;
  riskReward: string; // e.g. "1 : 2.3"
  confidence: number; // 0-100
  strategyUsed: string;
  reason: string;
  entryTiming: string;
  exitTiming: string;
  timeframe: Timeframe;
  time: string; // scan timestamp, formatted
  historicalEdge?: HistoricalEdge;
  /** Set for Breakout Blitz rows: Pre-Breakout / Breakout Confirmed / Breakout Failed */
  breakout?: BreakoutInfo;
  /** Set for Trend Rider rows: Trend Start / Pullback / Ride, with the frozen plan and the evidence behind it */
  trend?: TrendInfo;
};

export type IndicatorReading = { key: IndicatorKey; label: string; vote: number; note: string };
export type AIStrategyReading = {
  key: AIStrategyKey;
  label: string;
  applicable: boolean;
  signal: Signal;
  confidence: number;
  reason: string;
  entryTiming: string;
  exitTiming: string;
  timeframe: Timeframe;
  historicalEdge?: HistoricalEdge;
  breakout?: BreakoutInfo;
  trend?: TrendInfo;
};

export type StockAnalysis = {
  stock: Stock;
  regime: MarketRegime;
  indicators: IndicatorReading[];
  aiStrategies: AIStrategyReading[];
  summary: {
    bullishCount: number;
    bearishCount: number;
    neutralCount: number;
    lean: "strong_bullish" | "bullish" | "mixed" | "bearish" | "strong_bearish";
    conflictNote?: string;
  };
};

export type ScanFilters = {
  indicators: IndicatorKey[];
  aiStrategies: AIStrategyKey[];
};
