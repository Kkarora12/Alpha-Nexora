import { Candle, Stock } from "@/types";
import { Granularity } from "@/lib/granularity";

/** Deterministic pseudo-random candles, 6 per IST day starting 09:15 IST, weekdays only not required. */
export function makeCandles(n: number, opts: { volume?: number; start?: number; perDay?: number } = {}): Candle[] {
  const perDay = opts.perDay ?? 6;
  const start = opts.start ?? Date.UTC(2026, 0, 5, 3, 45) / 1000; // 09:15 IST
  let s = 12345;
  const rand = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  let price = 1000;
  const out: Candle[] = [];
  for (let i = 0; i < n; i++) {
    const day = Math.floor(i / perDay);
    const slot = i % perDay;
    const open = price;
    const close = Math.max(1, open + (rand() - 0.48) * 12);
    out.push({
      time: start + day * 86400 + slot * 3600,
      open,
      high: Math.max(open, close) + rand() * 4,
      low: Math.min(open, close) - rand() * 4,
      close,
      volume: opts.volume ?? Math.floor(1000 + rand() * 5000),
    });
    price = close;
  }
  return out;
}

export function makeStock(candles: Candle[], overrides: Partial<Stock> = {}, granularity: Granularity = "1h"): Stock {
  const last = candles[candles.length - 1];
  return {
    symbol: "TEST",
    name: "Test Co",
    exchange: "NSE",
    ltp: last?.close ?? 0,
    changePct: 0,
    candles,
    granularity,
    dataSource: "live",
    ...overrides,
  };
}
