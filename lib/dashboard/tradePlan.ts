import type { Candle } from "@/types";
import type { BreakoutAnalysis } from "@/lib/breakout/analyze";
import { atrSeries, emaSeries } from "@/lib/indicatorCache";

// The Entry / Stop-loss / Target shown on a dashboard chart. Where it comes from, in order:
//   1. the scan result for that stock (so the chart matches the table you just looked at),
//   2. the breakout detector's plan for the chart's own candles,
//   3. a plain trend plan sized with ATR (same 1.5 ATR stop / 2.5 ATR target proportions as the scanner).
// null = no clear plan (e.g. a sideways stock with no breakout setup).

export type PlanSource = "scan" | "breakout" | "trend";

export type TradePlan = {
  source: PlanSource;
  sourceLabel: string;
  side: "BUY" | "SELL";
  entry: number;
  stopLoss: number;
  target: number;
  riskReward: number;
  riskPct: number;
  rewardPct: number;
};

export type ScanPlanInput = { side: "BUY" | "SELL"; entry: number; stopLoss: number; target: number; label: string };

function finish(source: PlanSource, sourceLabel: string, side: "BUY" | "SELL", entry: number, stopLoss: number, target: number): TradePlan | null {
  if (![entry, stopLoss, target].every((v) => Number.isFinite(v) && v > 0)) return null;
  const risk = side === "BUY" ? entry - stopLoss : stopLoss - entry;
  const reward = side === "BUY" ? target - entry : entry - target;
  if (!(risk > 0) || !(reward > 0)) return null; // stop/target must be on the correct sides of entry
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { source, sourceLabel, side, entry: r2(entry), stopLoss: r2(stopLoss), target: r2(target), riskReward: r2(reward / risk), riskPct: r2((risk / entry) * 100), rewardPct: r2((reward / entry) * 100) };
}

export function buildTradePlan(args: { candles: Candle[]; price: number; scan?: ScanPlanInput | null; breakout?: BreakoutAnalysis | null }): TradePlan | null {
  const { candles, price, scan, breakout } = args;

  if (scan) {
    const p = finish("scan", scan.label, scan.side, scan.entry, scan.stopLoss, scan.target);
    if (p) return p;
  }
  if (breakout) {
    const label = breakout.status === "BREAKOUT_FAILED" ? "Failed breakout (reference)" : breakout.status === "PRE_BREAKOUT" ? "Pre-breakout plan" : "Breakout plan";
    const p = finish("breakout", label, breakout.plan.side, breakout.plan.entry, breakout.plan.stopLoss, breakout.plan.target);
    if (p) return p;
  }

  const n = candles.length;
  if (n < 55) return null;
  const atr = atrSeries(candles, 14)[n - 1];
  const e20 = emaSeries(candles, 20)[n - 1];
  const e50 = emaSeries(candles, 50)[n - 1];
  if (!(atr > 0) || !Number.isFinite(e20) || !Number.isFinite(e50)) return null;
  if (price > e20 && e20 > e50) return finish("trend", "Trend plan (ATR)", "BUY", price, price - 1.5 * atr, price + 2.5 * atr);
  if (price < e20 && e20 < e50) return finish("trend", "Trend plan (ATR)", "SELL", price, price + 1.5 * atr, price - 2.5 * atr);
  return null;
}
