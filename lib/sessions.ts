import { Candle } from "@/types";

// ---------------------------------------------------------------------------
// Trading-session helpers. NSE sessions are defined in IST (UTC+05:30), so a
// "trading day" boundary is an IST midnight, not a UTC one.
// ---------------------------------------------------------------------------

export const IST_OFFSET_SECONDS = 5.5 * 3600;

/** Integer identifying the IST calendar day a unix-seconds timestamp falls on. */
export function istDayKey(unixSeconds: number): number {
  return Math.floor((unixSeconds + IST_OFFSET_SECONDS) / 86400);
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/**
 * Percentage change of `ltp` versus the final close of the PREVIOUS trading
 * session found in `candles` -- i.e. the "daily change" every quote screen
 * shows.
 *
 * It's derived from the candles themselves on purpose. Different providers
 * expose "previous close" differently (or not at all for intraday ranges),
 * and falling back to "previous candle" silently turns a daily % into an
 * hourly/5-minute one. The same function is used for live quotes, mock data
 * and the backtest's as-of snapshots, so the number always means the same
 * thing. If the data only contains a single session, it falls back to that
 * session's opening price.
 */
export function changeVsPreviousSession(candles: Candle[], ltp?: number): number {
  const n = candles.length;
  if (n === 0) return 0;
  const price = ltp ?? candles[n - 1].close;
  const today = istDayKey(candles[n - 1].time);

  let j = n - 1;
  while (j >= 0 && istDayKey(candles[j].time) === today) j--;

  const reference = j >= 0 ? candles[j].close : candles[0].open;
  if (!Number.isFinite(reference) || reference === 0) return 0;
  return round2(((price - reference) / reference) * 100);
}
