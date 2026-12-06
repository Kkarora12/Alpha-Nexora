import type { Candle } from "@/types";
import { atrSeries } from "@/lib/indicatorCache";
import { GRANULARITIES, Granularity } from "@/lib/granularity";
import type { BreakoutAnalysis } from "./analyze";
import type { FollowThrough } from "./followThrough";

// ---------------------------------------------------------------------------
// "When will it break out?" -- an honest ESTIMATE, never a promise.
//
// Nobody can name the minute a breakout happens. What can be said:
//   * how long this stock's own earlier setups took to break (median and the middle 50%), else the same
//     statistic pooled over every stock in the scan, else
//   * a volatility model: the typical number of candles a random walk with this stock's ATR needs to cover the
//     remaining distance, tightened if price is already drifting toward the level.
// The estimate is turned into clock times (IST, skipping weekends) for the CLOSE of the candle by which the break
// would be confirmed on a close, and capped by the setup's own expiry.
// ---------------------------------------------------------------------------

export type BreakoutTiming = {
  kind: "expected" | "hold-test" | "confirmed" | "failed";
  basis: "this-stock-history" | "all-stocks-history" | "volatility-model" | "hold-rule" | "event";
  /** unix seconds: candle CLOSE times */
  likely: number;
  earliest?: number;
  latest?: number;
  likelyCandles?: number;
  earliestCandles?: number;
  latestCandles?: number;
  /** when the setup stops being valid if nothing happens (pre-breakout / triggered) */
  expiresAt?: number;
  /** % of comparable past setups that broke out within the follow-through horizon */
  breakoutChancePct?: number;
  chanceSamples?: number;
  /** ready-to-show sentence */
  summary: string;
};

const OPEN_SECONDS = 9 * 3600 + 15 * 60; // 09:15 IST
const IST = 19800;

/** Close time of the candle `n` candles after the candle that STARTED at `lastStart` (n = 0 is that candle itself). */
export function candleCloseAfter(lastStart: number, n: number, granularity: Granularity): number {
  const cfg = GRANULARITIES[granularity];
  const d = cfg.candlesPerDay;
  const len = cfg.candleMinutes * 60;
  const t = lastStart + IST;
  let day = Math.floor(t / 86400);
  const sod = t - day * 86400;
  const slot = Math.min(d - 1, Math.max(0, Math.round((sod - OPEN_SECONDS) / len)));
  const idx = slot + Math.max(0, Math.round(n));
  let days = Math.floor(idx / d);
  const slotNew = idx % d;
  while (days > 0) {
    day++;
    const dow = (day + 4) % 7; // 1970-01-01 was a Thursday; 0 = Sunday
    if (dow !== 0 && dow !== 6) days--;
  }
  return day * 86400 + OPEN_SECONDS + slotNew * len + len - IST;
}

const fmtIST = (unix: number) => {
  const parts = new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(unix * 1000));
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${g("weekday")} ${g("day")} ${g("month")}, ${g("hour")}:${g("minute")} IST`;
};

const hhmm = (unix: number) => fmtIST(unix).split(", ")[1];
const sameDay = (a: number, b: number) => Math.floor((a + IST) / 86400) === Math.floor((b + IST) / 86400);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function windowText(earliest: number, likely: number, latest: number) {
  if (sameDay(earliest, latest)) return `${fmtIST(likely)} (window ${hhmm(earliest)} – ${hhmm(latest)})`;
  return `${fmtIST(likely)} (window ${fmtIST(earliest)} → ${fmtIST(latest)})`;
}

export function estimateBreakoutTiming(candles: Candle[], a: BreakoutAnalysis, ft: FollowThrough | null | undefined, granularity: Granularity): BreakoutTiming | null {
  const k = candles.length - 1;
  if (k < 20) return null;
  const cfg = GRANULARITIES[granularity];
  const lastStart = candles[k].time;
  const closeOf = (n: number) => candleCloseAfter(lastStart, n, granularity);

  if (a.status === "BREAKOUT_CONFIRMED" || a.status === "BREAKOUT_FAILED") {
    const at = a.signalTime + cfg.candleMinutes * 60;
    const confirmed = a.status === "BREAKOUT_CONFIRMED";
    return {
      kind: confirmed ? "confirmed" : "failed", basis: "event", likely: at,
      summary: `${confirmed ? "Confirmed" : "Failed"} at the close of the candle ending ${fmtIST(at)}.`,
    };
  }

  const expires = Math.max(1, a.expiresInCandles);

  if (a.phase === "triggered") {
    const left = Math.min(expires, a.holdCandlesLeft ?? 1);
    const likely = closeOf(left);
    return {
      kind: "hold-test", basis: "hold-rule", likely, likelyCandles: left, earliest: likely, earliestCandles: left,
      latest: closeOf(expires), latestCandles: expires, expiresAt: closeOf(expires),
      summary: `The level has already broken. Confirmation is due at the close of the candle ending ${fmtIST(likely)}, provided price keeps holding above it (the trigger expires ${fmtIST(closeOf(expires))}).`,
    };
  }

  // coiling: when might the level break?
  const s = a.direction;
  const atr = atrSeries(candles, 14)[k];
  const close = candles[k].close;
  const dist = Math.max(0, s * (a.level - close));
  const v = (s * (close - candles[Math.max(0, k - 6)].close)) / 6; // recent drift toward the level, per candle
  const age = a.signalAge;

  let basis: BreakoutTiming["basis"] = "volatility-model";
  let likelyC: number;
  let earliestC: number;
  let latestC: number;
  const own = ft?.delay;
  const pooled = ft?.pooled?.delay;
  const hist = own ?? pooled;
  if (hist && hist.p75 - age >= 1) {
    basis = own ? "this-stock-history" : "all-stocks-history";
    likelyC = Math.max(1, hist.median - age);
    earliestC = Math.max(1, Math.min(likelyC, hist.p25 - age));
    latestC = Math.max(likelyC, hist.p75 - age);
  } else {
    const rw = atr > 0 ? (dist / (0.55 * atr)) ** 2 : expires;
    const drift = atr > 0 && v > 0.03 * atr ? dist / v : Infinity;
    const n = clamp(Math.min(rw, drift), 1, expires);
    likelyC = Math.ceil(n);
    earliestC = Math.max(1, Math.floor(n * 0.5));
    latestC = Math.ceil(n * 2);
  }
  likelyC = Math.min(likelyC, expires);
  earliestC = Math.min(earliestC, likelyC);
  latestC = Math.min(Math.max(latestC, likelyC), expires);

  const likely = closeOf(likelyC);
  const earliest = closeOf(earliestC);
  const latest = closeOf(latestC);
  const chanceSrc = ft && ft.occurrences >= 5 ? { rate: ft.rate, n: ft.occurrences, who: "this stock's" } : ft?.pooled && ft.pooled.occurrences >= 5 ? { rate: ft.pooled.rate, n: ft.pooled.occurrences, who: "all scanned stocks'" } : null;
  const basisText = basis === "this-stock-history"
    ? `this stock's earlier breakouts took a median of ${hist!.median} candles (${hist!.samples} cases)`
    : basis === "all-stocks-history"
    ? `across all scanned stocks, breakouts took a median of ${hist!.median} candles (${hist!.samples} cases)`
    : `price needs to travel ${(dist / Math.max(atr, 1e-9)).toFixed(1)}× ATR${v > 0.03 * atr ? " and is already drifting toward the level" : ""}`;
  return {
    kind: "expected", basis, likely, earliest, latest, likelyCandles: likelyC, earliestCandles: earliestC, latestCandles: latestC,
    expiresAt: closeOf(expires),
    breakoutChancePct: chanceSamples(chanceSrc)?.rate, chanceSamples: chanceSamples(chanceSrc)?.n,
    summary: `If it breaks, most likely by the close at ${windowText(earliest, likely, latest)}. Basis: ${basisText}.${chanceSrc ? ` ${chanceSrc.rate}% of ${chanceSrc.who} ${chanceSrc.n} comparable setups did break out within 3 days.` : ""} The setup expires ${fmtIST(closeOf(expires))} if it hasn't. This is an estimate, not a promise.`,
  };
}

function chanceSamples(src: { rate: number; n: number } | null) {
  return src;
}
