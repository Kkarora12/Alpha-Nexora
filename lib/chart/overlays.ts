import { Candle } from "@/types";
import { ema, bollinger, vwap } from "@/lib/indicators";
import { istDayKey } from "@/lib/sessions";

// Indicator overlays for the chart. They reuse the SAME math as the scanner
// (lib/indicators.ts), so what you see on the chart is what produced the signal.

export type Point = { time: number; value: number };

function toPoints(candles: Candle[], values: ArrayLike<number>): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < candles.length; i++) {
    const v = values[i];
    if (Number.isFinite(v)) out.push({ time: candles[i].time, value: v });
  }
  return out;
}

export function emaPoints(candles: Candle[], period: number): Point[] {
  return toPoints(candles, ema(candles.map((c) => c.close), period));
}

/** Session-anchored VWAP; empty when the instrument reports no volume (e.g. indices). */
export function vwapPoints(candles: Candle[]): Point[] {
  return toPoints(candles, vwap(candles));
}

export function bollingerPoints(candles: Candle[]): { upper: Point[]; mid: Point[]; lower: Point[] } {
  const b = bollinger(candles.map((c) => c.close));
  return { upper: toPoints(candles, b.upper), mid: toPoints(candles, b.mid), lower: toPoints(candles, b.lower) };
}

export const hasVolume = (candles: Candle[]) => candles.some((c) => c.volume > 0);

/**
 * VWAP for drawing, split into one line per trading session. VWAP restarts every day, so a
 * single continuous line would draw a misleading vertical jump from yesterday's close to
 * today's open. Separate lines per session are correct by construction.
 */
export function vwapSessions(candles: Candle[]): { day: number; points: Point[] }[] {
  const values = vwap(candles);
  const sessions: { day: number; points: Point[] }[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (!Number.isFinite(values[i])) continue; // no volume yet: nothing to draw
    const day = istDayKey(candles[i].time);
    let s = sessions[sessions.length - 1];
    if (!s || s.day !== day) {
      s = { day, points: [] };
      sessions.push(s);
    }
    s.points.push({ time: candles[i].time, value: values[i] });
  }
  return sessions;
}
