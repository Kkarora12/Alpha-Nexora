import type { Candle } from "@/types";
import { adxSeries, atrSeries, emaSeries, macdSeries, rsiSeries, vwapSeries } from "@/lib/indicatorCache";
import { supportResistance } from "@/lib/indicators";

// Key indicator readings for the dashboard strip. Same math as the scanner (lib/indicators.ts).

export type Tri = 1 | -1 | 0;

export type IndicatorSnapshot = {
  rsi: number | null;
  rsiTrend: Tri; // vs a few candles ago
  macdHist: number | null;
  macdTrend: Tri; // histogram rising / falling
  adx: number | null;
  trend: "UP" | "DOWN" | "SIDEWAYS";
  ema20: number | null;
  ema50: number | null;
  atr: number | null;
  atrPct: number | null;
  /** latest candle's volume vs the average of the previous 20; null if no volume data */
  volumeRatio: number | null;
  support: number | null;
  resistance: number | null;
  vwap: number | null;
};

const fin = (n: number | undefined): number | null => (n !== undefined && Number.isFinite(n) ? n : null);
const tri = (a: number | null, b: number | null): Tri => (a === null || b === null ? 0 : a > b ? 1 : a < b ? -1 : 0);

export function indicatorSnapshot(candles: Candle[], price: number | undefined, candlesPerDay: number): IndicatorSnapshot | null {
  const n = candles.length;
  if (n < 30) return null;
  const last = n - 1;
  const px = price ?? candles[last].close;
  const back = Math.max(3, Math.round(candlesPerDay * 0.5));

  const rsi = rsiSeries(candles);
  const hist = macdSeries(candles).histogram;
  const ema20 = fin(emaSeries(candles, 20)[last]);
  const ema50 = fin(emaSeries(candles, 50)[last]);
  const atr = fin(atrSeries(candles, 14)[last]);

  const trend: IndicatorSnapshot["trend"] =
    ema20 !== null && ema50 !== null && px > ema20 && ema20 > ema50 ? "UP" : ema20 !== null && ema50 !== null && px < ema20 && ema20 < ema50 ? "DOWN" : "SIDEWAYS";

  // average volume of the 20 candles before the latest
  let volSum = 0;
  let volCount = 0;
  for (let i = Math.max(0, last - 20); i < last; i++) {
    volSum += candles[i].volume;
    volCount++;
  }
  const avgVol = volCount ? volSum / volCount : 0;

  const sr = supportResistance(candles, Math.min(n, Math.max(20, Math.round(candlesPerDay * 10))));
  const vw = fin(vwapSeries(candles)[last]);

  return {
    rsi: fin(rsi[last]),
    rsiTrend: tri(fin(rsi[last]), fin(rsi[last - back])),
    macdHist: fin(hist[last]),
    macdTrend: tri(fin(hist[last]), fin(hist[last - back])),
    adx: fin(adxSeries(candles).adx[last]),
    trend, ema20, ema50, atr,
    atrPct: atr !== null && px > 0 ? (atr / px) * 100 : null,
    volumeRatio: avgVol > 0 ? candles[last].volume / avgVol : null,
    support: Number.isFinite(sr.support) ? sr.support : null,
    resistance: Number.isFinite(sr.resistance) ? sr.resistance : null,
    vwap: vw,
  };
}
