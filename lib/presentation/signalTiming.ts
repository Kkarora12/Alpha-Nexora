import type { ScanResult } from "@/types";

/**
 * Human-readable, per-symbol timing context for the UI.
 * This only formats values already produced by the scanner; it does not
 * calculate or alter signals, entries, stops, targets, or strategy rules.
 */
function candleLabel(result: ScanResult): string {
  return result.stock.granularity === "5m" ? "5-minute" : "1-hour";
}

function money(value: number): string {
  return `₹${value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function entryTimingForResult(result: ScanResult): string {
  const { stock } = result;
  const candle = candleLabel(result);
  const context = result.entryTiming?.trim() || "No entry condition is available.";

  if (result.signal === "WATCH") {
    return `No entry trigger yet for ${stock.name} (${stock.symbol}). ${context}. Planned entry reference: ${money(result.entry)}; latest price: ${money(stock.ltp)}. Check again after the next ${candle} candle closes.`;
  }

  return `${result.signal} setup for ${stock.name} (${stock.symbol}) using ${result.strategyUsed}. ${context}. Planned entry: ${money(result.entry)}; latest price: ${money(stock.ltp)}. Recheck the setup after the next ${candle} candle closes.`;
}

export function exitTimingForResult(result: ScanResult): string {
  const { stock } = result;
  const candle = candleLabel(result);
  const context = result.exitTiming?.trim() || "No exit condition is available.";

  return `For ${stock.name} (${stock.symbol}), the scanner's planned stop is ${money(result.stopLoss)} and target is ${money(result.target)} (risk/reward ${result.riskReward}). ${context}. Review the plan after each ${candle} candle closes.`;
}
