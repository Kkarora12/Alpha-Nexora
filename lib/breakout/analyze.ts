import type { Candle } from "@/types";
import {
  atrSeries, bollingerSeries, cumVolumeSeries, emaSeries, macdSeries, rollingHighSeries, rollingLowSeries, rsiSeries, seriesMemo, baseOf,
} from "@/lib/indicatorCache";

// ---------------------------------------------------------------------------
// Breakout detector -- a causal, stateful signal lifecycle.
//
// Classifies a stock, from its candles alone, as one of:
//
//   PRE_BREAKOUT        coiling just under a tested resistance level with volume building and momentum
//                       turning up ("getting ready"), OR it has just closed through the level on credible
//                       volume and is waiting for the hold test ("triggered, not yet confirmed").
//   BREAKOUT_CONFIRMED  closed through the level on expanded volume, HELD it for the required number of
//                       candles (or was decisive enough to skip the wait) with momentum aligned.
//   BREAKOUT_FAILED     a credible breakout that then closed back through the level (or hit its stop).
//
// ...or null when nothing notable is happening. Everything is mirrored for downside breakdowns (support
// instead of resistance) by working in a "signed" price space (s = +1 upside, s = -1 downside).
//
// WHY A LIFECYCLE (and not a fresh look at the last candle every time):
//
//   Every signal is born on one specific candle. At that moment its level, ATR, entry, stop-loss and
//   target are computed ONCE and frozen. From then on the signal only moves through its phases
//   (PRE -> TRIGGERED -> CONFIRMED -> FAILED, or it is dropped when invalidated / expired); its trade
//   levels never change with the live price. A new signal (new id, new levels) can only appear after the
//   old one ended.
//
//   The lifecycle is computed by walking the candles forward once, using only candles[0..k] at step k.
//   The state at candle k is therefore identical no matter how many candles come after it: new candles
//   can add history, never rewrite it (no repainting). Results are memoised on the base candle array, so
//   asking for the state at any prefix (live scan, backtest, follow-through statistic) is O(1).
//
// All thresholds are named constants below so they can be tuned in one place. These are heuristics for
// ranking setups, not predictions: use the factor breakdown and the follow-through statistic to judge them.
// ---------------------------------------------------------------------------

export type BreakoutStatus = "PRE_BREAKOUT" | "BREAKOUT_CONFIRMED" | "BREAKOUT_FAILED";

export const BREAKOUT_LABELS: Record<BreakoutStatus, string> = {
  PRE_BREAKOUT: "Pre-Breakout",
  BREAKOUT_CONFIRMED: "Breakout Confirmed",
  BREAKOUT_FAILED: "Breakout Failed",
};

export const BREAKOUT_DESCRIPTIONS: Record<BreakoutStatus, string> = {
  PRE_BREAKOUT: "Showing early signs of a potential breakout",
  BREAKOUT_CONFIRMED: "Price crossed the resistance level and held it with volume",
  BREAKOUT_FAILED: "Price failed to sustain above the breakout level",
};

export type BreakoutFactor = {
  key: string;
  label: string;
  passed: boolean;
  /** false when the test can't be evaluated (e.g. no volume data for an index) */
  applicable: boolean;
  /** 0-1 partial credit used for the overall score */
  score: number;
  detail: string;
};

export type BreakoutPlan = {
  /** The side a trade following this status would take. For BREAKOUT_FAILED it is the opposite of the failed breakout (reference only). */
  side: "BUY" | "SELL";
  /** FROZEN when the signal was created: the trigger price (just through the level), not the live price. */
  entry: number;
  /** FROZEN: structural stop under the base (above it, for shorts). */
  stopLoss: number;
  /** FROZEN: measured-move target, bounded between MIN_REWARD_RISK and MAX_REWARD_RISK. */
  target: number;
  /** reward / risk measured from the frozen entry */
  riskReward: number;
  /** STOP = enter only if price trades through `entry`; REVERSE = reference plan for fading a failed break */
  entryType?: "STOP" | "REVERSE";
  /** a sensible zone for a late / retest entry (the level up to half an ATR beyond it) */
  entryZone?: { low: number; high: number };
  /** live advisory: price has run more than EXTENDED_ATR beyond the entry -- don't chase */
  extended?: boolean;
  /** live advisory: reward / risk if you entered at the latest close instead of at `entry` */
  liveRiskReward?: number;
  /** plain-language guidance on how to use the entry right now */
  entryNote?: string;
  /** candle time at which these levels were frozen */
  frozenAt?: number;
};

export type BreakoutAnalysis = {
  status: BreakoutStatus;
  /** +1: breakout through resistance (up). -1: breakdown through support (down). */
  direction: 1 | -1;
  /** the resistance (or support) level being tested / broken */
  level: number;
  /** 0-100 overall quality of the setup (frozen when the status was assigned) */
  score: number;
  /** PRE: % of price still to travel to the level (positive = not yet broken). Breakout statuses: % beyond the level (positive = through it, in the breakout direction). */
  distancePct: number;
  /** candles since the breakout candle (breakout statuses and triggered pre-breakouts) */
  ageCandles?: number;
  volumeRatio?: number;
  touches?: number;
  factors: BreakoutFactor[];
  plan: BreakoutPlan;
  summary: string;
  /** stable id of the signal this reading belongs to: identical on every scan until a new signal replaces it */
  signalId: string;
  /** candle time the CURRENT status was assigned (e.g. the confirmation candle) */
  signalTime: number;
  /** candle time the signal's trade levels were frozen (the setup candle) */
  setupTime: number;
  /** candles since the current status was assigned (0 = it happened on the latest candle) */
  signalAge: number;
  /** candles left before this setup expires if nothing happens (PRE) or leaves the board (CONFIRMED / FAILED) */
  expiresInCandles: number;
  /** candles still needed for the hold test (triggered pre-breakouts only) */
  holdCandlesLeft?: number;
  /** finer lifecycle position: PRE_BREAKOUT is "coiling" until the level breaks, then "triggered" until the hold test passes */
  phase: "coiling" | "triggered" | "confirmed" | "failed";
};

export type BreakoutOptions = {
  /** candles in one trading day (1h: 6, 5m: 75, 15m: 25, 1D: 1) */
  candlesPerDay: number;
  /** resistance lookback in trading days; default adapts to the history available (max 20). Pass it explicitly for fully stable history. */
  lookbackDays?: number;
};

// ---- tunable thresholds ------------------------------------------------------
export const T = {
  MIN_LOOKBACK_DAYS: 3,
  MAX_LOOKBACK_DAYS: 20,
  MIN_LOOKBACK_CANDLES: 10,
  WARMUP_CANDLES: 25, // history needed beyond the lookback window (ATR / RSI / MACD warm-up)
  BREAK_BUFFER_ATR: 0.1, // a close must clear the level by this many ATRs to count as a breakout
  FAIL_ATR: 0.3, // closing back this far under the level (in ATRs) = failed
  // --- breakout candle quality ---
  TRIGGER_VOLUME: 1.1, // minimum volume ratio for a break to be taken seriously at all (otherwise it is noise)
  CONFIRM_VOLUME: 1.4, // volume ratio (peak of the break candle and the hold candles) needed to CONFIRM
  CONFIRM_CLOSE_STRENGTH: 0.6, // breakout candle must close in its upper 40% (lower 40% for downside)
  FAIL_MIN_VOLUME: 1.2, // a "failed" breakout must have been credible: strong close and at least this volume ratio
  // --- hold test ---
  HOLD_CANDLES_PER_DAY: 12, // hold candles = round(candlesPerDay / this), clamped 1..3  (1h: 1, 15m: 2, 5m: 3)
  MAX_HOLD_CANDLES: 3,
  CONFIRM_PATIENCE: 3, // extra candles allowed for volume / momentum to line up before the trigger is dropped
  FAST_VOLUME: 2.0, // a decisive break (volume, close, momentum, not over-extended) is confirmed on the break candle itself
  FAST_CLOSE_STRENGTH: 0.75,
  FAST_MAX_EXTENSION_ATR: 2.0,
  CONFIRM_RSI: 52,
  EXTENDED_ATR: 1.5, // live: price this far beyond the entry = extended, don't chase
  // --- pre-breakout ---
  PRE_MIN_DISTANCE_ATR: 1.5,
  PRE_DISTANCE_PCT: 0.006,
  PRE_ABS_MAX_PCT: 0.02,
  PRE_FULL_DISTANCE_ATR: 0.5, // full proximity score inside this
  CONTRACTION: 0.85, // short ATR / long ATR at or below = volatility contraction
  SQUEEZE_PERCENTILE: 0.35, // Bollinger bandwidth in the bottom 35% of the last 60 bars
  COIL_SHARE: 0.7, // share of recent closes inside the coil band under the level
  COIL_ATR: 3, // coil band = max(3 ATR, 1.2% of price) under the level
  COIL_PCT: 0.012,
  HIGHER_LOW_TOLERANCE_ATR: 0.25, // the coil's later lows must not sag below its earlier lows by more than this
  VOLUME_BUILDUP: 1.15, // recent average volume vs. baseline
  UP_VOLUME_SHARE: 0.52,
  RSI_LOW: 52,
  RSI_HIGH: 78,
  TOUCH_ATR: 0.3, // a high within this many ATRs of the level counts as a test of it
  MIN_TOUCHES: 2,
  MIN_LEVEL_AGE_CANDLES: 4, // the level's first test must be at least this old (or MIN_LEVEL_AGE_DAYS, whichever is longer)
  MIN_LEVEL_AGE_DAYS: 0.75,
  MIN_SCORE: 55,
  // --- plan (all distances use the ATR frozen when the signal is created) ---
  STOP_ATR_MIN: 1.0,
  STOP_ATR_MAX: 2.5,
  MIN_REWARD_RISK: 2,
  MAX_REWARD_RISK: 4,
  // --- lifetimes, in trading days (converted to candles, clamped) ---
  PRE_LIFE_DAYS: 4,
  CONFIRMED_LIFE_DAYS: 3,
  FAILED_LIFE_DAYS: 1,
} as const;

const WEIGHTS = { proximity: 0.25, consolidation: 0.2, volume: 0.2, momentum: 0.2, structure: 0.15 } as const;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const clamp01 = (n: number) => clamp(n, 0, 1);
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Sign = 1 | -1;

type Ctx = {
  c: Candle[];
  d: number;
  L: number;
  s: Sign;
  atr: ArrayLike<number>;
  cum: ArrayLike<number>;
  rsi: ArrayLike<number>;
  hist: ArrayLike<number>;
  e20: ArrayLike<number>;
  e50: ArrayLike<number>;
  atr5: ArrayLike<number>;
  atr20: ArrayLike<number>;
  bb: { upper: ArrayLike<number>; mid: ArrayLike<number>; lower: ArrayLike<number> };
  priorMax: (k: number) => number; // highest (signed) high over the L candles BEFORE k
  holdN: number;
  preLife: number;
  confLife: number;
  failLife: number;
  wb: number;
};

const hi = (c: Candle[], i: number, s: Sign) => (s > 0 ? c[i].high : -c[i].low);
const lo = (c: Candle[], i: number, s: Sign) => (s > 0 ? c[i].low : -c[i].high);
const cl = (c: Candle[], i: number, s: Sign) => s * c[i].close;

const meanVolume = (ctx: Ctx, a: number, b: number) => {
  const from = Math.max(0, a);
  if (b < from) return 0;
  return (ctx.cum[b] - (from > 0 ? ctx.cum[from - 1] : 0)) / (b - from + 1);
};

const baseWindow = (d: number) => clamp(Math.round(1.5 * d), 6, 60);

/** Resolve the lookback length (in candles) for a series, or null if there isn't enough history. */
function resolveWindow(n: number, opts: BreakoutOptions): { d: number; L: number } | null {
  const d = Math.max(1, Math.round(opts.candlesPerDay));
  const lbDays = opts.lookbackDays ?? clamp(Math.floor((n / d) * 0.5), T.MIN_LOOKBACK_DAYS, T.MAX_LOOKBACK_DAYS);
  const L = Math.max(T.MIN_LOOKBACK_CANDLES, Math.round(lbDays * d));
  return n >= L + T.WARMUP_CANDLES ? { d, L } : null;
}

function makeCtx(base: Candle[], d: number, L: number, s: Sign): Ctx {
  const rollHigh = rollingHighSeries(base, L);
  const rollLow = rollingLowSeries(base, L);
  return {
    c: base, d, L, s,
    atr: atrSeries(base, 14),
    cum: cumVolumeSeries(base),
    rsi: rsiSeries(base),
    hist: macdSeries(base).histogram,
    e20: emaSeries(base, 20),
    e50: emaSeries(base, 50),
    atr5: atrSeries(base, 5),
    atr20: atrSeries(base, 20),
    bb: bollingerSeries(base),
    priorMax: (k) => (s > 0 ? rollHigh[k - 1] : -rollLow[k - 1]),
    holdN: clamp(Math.round(d / T.HOLD_CANDLES_PER_DAY), 1, T.MAX_HOLD_CANDLES),
    preLife: clamp(Math.round(T.PRE_LIFE_DAYS * d), 10, 60),
    confLife: clamp(Math.round(T.CONFIRMED_LIFE_DAYS * d), 8, 40),
    failLife: clamp(Math.round(T.FAILED_LIFE_DAYS * d), 4, 24),
    wb: baseWindow(d),
  };
}

function minLo(ctx: Ctx, from: number, to: number) {
  let m = Infinity;
  for (let i = Math.max(0, from); i <= to; i++) m = Math.min(m, lo(ctx.c, i, ctx.s));
  return m;
}

/** The trade plan, in signed space, from a level, the base low and the ATR at the moment of creation. */
function planFor(level: number, baseLow: number, atrF: number, px: number) {
  const buffer = Math.max(0.1 * atrF, 0.0002 * Math.abs(px), 0.01);
  const entry = level + buffer; // buy-stop just through the level
  const rawRisk = entry - (baseLow - 0.2 * atrF);
  // the stop must always sit a safe distance beyond where price is NOW (otherwise a coil that is already
  // 3 ATR under the level would be stopped out on creation)
  const minRisk = Math.max(T.STOP_ATR_MIN * atrF, entry - px + 0.75 * atrF);
  const risk = clamp(rawRisk, minRisk, Math.max(T.STOP_ATR_MAX * atrF, minRisk));
  const stop = entry - risk;
  const measured = level + Math.max(0, level - baseLow);
  const target = clamp(measured, entry + T.MIN_REWARD_RISK * risk, entry + T.MAX_REWARD_RISK * risk);
  return { entry, stop, target };
}

function momentumState(ctx: Ctx, k: number) {
  const rsi = ctx.rsi[k];
  const rsiS = ctx.s > 0 ? rsi : 100 - rsi;
  const h = ctx.hist[k] * ctx.s;
  const hPrev = (k > 0 ? ctx.hist[k - 1] : ctx.hist[k]) * ctx.s;
  const ok = rsiS >= T.CONFIRM_RSI && (h > 0 || h > hPrev);
  return { rsiS, h, hPrev, ok };
}

// ---- lifecycle state ------------------------------------------------------------

type Frozen = {
  id: string;
  s: Sign;
  level: number; // signed
  atr: number;
  createdIdx: number;
  startedAsPre: boolean;
  entry: number; // signed
  stop: number;
  target: number;
  baseLow: number;
  score: number;
  factors: BreakoutFactor[];
  touches?: number;
  volumeRatio?: number;
  summary: string;
};

type SigState = {
  f: Frozen;
  phase: "PRE" | "TRIGGERED" | "CONFIRMED" | "FAILED";
  /** candle at which the externally visible status began */
  statusIdx: number;
  breakIdx?: number;
  baseVol: number;
  volApplicable: boolean;
  volPeak: number;
  strength: number;
  confirmed?: { idx: number; score: number; factors: BreakoutFactor[]; summary: string };
  failed?: { idx: number; entry: number; stop: number; target: number; score: number; factors: BreakoutFactor[]; summary: string };
};

type Lifecycle = { states: (SigState | null)[]; created: Frozen[] };

const dirWordOf = (s: Sign) => (s > 0 ? "above resistance" : "below support");

function breakStats(ctx: Ctx, k: number) {
  const { c, s, L } = ctx;
  const baseline = meanVolume(ctx, k - L, k - 1);
  const volApplicable = baseline > 0;
  const volRatio = volApplicable ? c[k].volume / baseline : 0;
  const range = c[k].high - c[k].low;
  const strength = range > 0 ? (s > 0 ? (c[k].close - c[k].low) / range : (c[k].high - c[k].close) / range) : 1;
  const credible = (!volApplicable || volRatio >= T.TRIGGER_VOLUME) && strength >= T.CONFIRM_CLOSE_STRENGTH;
  return { baseline, volApplicable, volRatio, strength, credible };
}

function runLifecycle(base: Candle[], d: number, L: number, s: Sign): Lifecycle {
  const n = base.length;
  const ctx = makeCtx(base, d, L, s);
  const { c } = ctx;
  const states: (SigState | null)[] = new Array(n).fill(null);
  const created: Frozen[] = [];
  const k0 = Math.max(L, 30);
  let cur: SigState | null = null;
  let cooldown = 0;

  const drop = (k: number, cd = 3) => {
    cur = null;
    cooldown = k + cd;
  };

  const tryConfirm = (st: SigState, k: number, fast: boolean): SigState | null => {
    const f = st.f;
    const m = momentumState(ctx, k);
    const volOk = !st.volApplicable || st.volPeak >= T.CONFIRM_VOLUME;
    if (!m.ok || !volOk) return null;
    const age = k - (st.breakIdx as number);
    if (fast) {
      const ext = (cl(c, k, s) - f.level) / f.atr;
      const decisive = (!st.volApplicable || st.volPeak >= T.FAST_VOLUME) && st.strength >= T.FAST_CLOSE_STRENGTH && ext <= T.FAST_MAX_EXTENSION_ATR;
      if (!decisive) return null;
    } else {
      if (age < ctx.holdN) return null;
      for (let j = (st.breakIdx as number) + 1; j <= k; j++) if (!(cl(c, j, s) > f.level)) return null;
    }
    const volScore = st.volApplicable ? clamp01(st.volPeak / 2.5) : 0.6;
    const holdScore = fast ? 0.6 : 1;
    const momScore = clamp01((m.rsiS - 50) / 20) * 0.5 + (m.h > 0 ? 0.5 : 0.2);
    const coil = f.startedAsPre ? clamp01(f.score / 100) : 0.5;
    const score = clamp(Math.round(100 * (0.28 * volScore + 0.17 * clamp01(st.strength) + 0.15 * holdScore + 0.2 * momScore + 0.2 * coil)), 40, 99);
    const levelReal = r2(s * f.level);
    const dirWord = dirWordOf(s);
    const factors: BreakoutFactor[] = [
      { key: "level", label: "Closed through the level", passed: true, applicable: true, score: 1, detail: `Closed ${dirWord} ${fmt(levelReal)} (${((cl(c, k, s) - f.level) / f.atr).toFixed(1)}× ATR beyond it now)` },
      { key: "volume", label: "Volume confirmation", passed: volOk, applicable: st.volApplicable, score: volScore, detail: st.volApplicable ? `${st.volPeak.toFixed(1)}× average volume across the break` : "No volume data (not required)" },
      { key: "close", label: "Strong close", passed: true, applicable: true, score: clamp01(st.strength), detail: `Breakout candle closed in the ${s > 0 ? "upper" : "lower"} ${Math.round((1 - st.strength) * 100)}% of its range` },
      { key: "hold", label: "Holding the level", passed: true, applicable: true, score: holdScore, detail: fast ? "Decisive break: confirmed on the breakout candle" : `Held ${dirWord} for ${age} candle${age === 1 ? "" : "s"} after the break` },
      { key: "momentum", label: "Momentum aligned", passed: m.ok, applicable: true, score: momScore, detail: `RSI ${m.rsiS.toFixed(0)}, MACD histogram ${m.h >= 0 ? "positive" : "negative"}` },
    ];
    return {
      ...st, phase: "CONFIRMED", statusIdx: k,
      confirmed: {
        idx: k, score, factors,
        summary: `Closed ${dirWord} ${fmt(levelReal)}${st.volApplicable ? ` on ${st.volPeak.toFixed(1)}× volume` : ""} and ${fast ? "is decisive" : "held it"}.`,
      },
    };
  };

  const tryFail = (st: SigState, k: number): SigState | "drop" | null => {
    const f = st.f;
    const brokeBack = cl(c, k, s) < f.level - T.FAIL_ATR * f.atr || lo(c, k, s) <= f.stop;
    if (!brokeBack) return null;
    const credible = (!st.volApplicable || st.volPeak >= T.FAIL_MIN_VOLUME) && st.strength >= 0.5;
    if (!credible) return "drop"; // a weak poke that fell back is noise, not a failed breakout
    const b = st.breakIdx as number;
    let extreme = hi(c, b, s);
    for (let j = b + 1; j <= k; j++) extreme = Math.max(extreme, hi(c, j, s));
    const entry = f.level - T.FAIL_ATR * f.atr;
    const risk = clamp(Math.max(extreme, f.level) + 0.2 * f.atr - entry, T.STOP_ATR_MIN * f.atr, T.STOP_ATR_MAX * f.atr);
    const stop = entry + risk;
    const target = Math.min(f.baseLow, entry - 1.5 * risk);
    const levelReal = r2(s * f.level);
    const dirWord = dirWordOf(s);
    const age = k - b;
    const factors: BreakoutFactor[] = [
      { key: "level", label: "Broke the level", passed: true, applicable: true, score: 1, detail: `Closed ${dirWord} ${fmt(levelReal)} ${age} candle${age === 1 ? "" : "s"} before failing` },
      { key: "failure", label: "Failed to hold", passed: true, applicable: true, score: 1, detail: `Closed back through ${fmt(levelReal)} (${((f.level - cl(c, k, s)) / f.atr).toFixed(1)}× ATR under it)` },
      { key: "volume", label: "Breakout volume", passed: !st.volApplicable || st.volPeak >= T.CONFIRM_VOLUME, applicable: st.volApplicable, score: clamp01(st.volPeak / 2), detail: st.volApplicable ? `${st.volPeak.toFixed(1)}× average at the breakout` : "No volume data" },
    ];
    return {
      ...st, phase: "FAILED", statusIdx: k,
      failed: {
        idx: k, entry, stop, target,
        score: clamp(Math.round(40 + 40 * clamp01(st.volPeak / 2) + 20 * clamp01((k - b) / 6)), 30, 90),
        factors,
        summary: `Broke ${dirWord} ${fmt(levelReal)} but closed back through it — the breakout failed to hold${st.volApplicable && st.volPeak < T.CONFIRM_VOLUME ? " (volume behind the break was only modest)" : ""}.`,
      },
    };
  };

  for (let k = k0; k < n; k++) {
    const atrK = Number.isFinite(ctx.atr[k]) ? ctx.atr[k] : 0;
    if (cur) {
      const st: SigState = cur;
      const f = st.f;
      const px = cl(c, k, s);
      if (st.phase === "PRE") {
        // invalidated when price loses the base (the frozen stop) or the setup simply grows old
        if (px < f.stop || k - f.createdIdx > ctx.preLife) drop(k);
        else if (px > f.level + T.BREAK_BUFFER_ATR * f.atr) {
          const bs = breakStats(ctx, k);
          if (bs.credible) {
            let t: SigState = { ...st, phase: "TRIGGERED", breakIdx: k, baseVol: bs.baseline, volApplicable: bs.volApplicable, volPeak: bs.volRatio, strength: bs.strength };
            t = tryConfirm(t, k, true) ?? t;
            cur = t;
          } else if (px > f.level + 1.5 * f.atr) drop(k); // ran away without credible volume: not a breakout we trust
        }
      } else if (st.phase === "TRIGGERED" || st.phase === "CONFIRMED") {
        let t = st;
        if (t.phase === "TRIGGERED" && t.baseVol > 0) t = { ...t, volPeak: Math.max(t.volPeak, c[k].volume / t.baseVol) };
        const failed = tryFail(t, k);
        if (failed === "drop") drop(k);
        else if (failed) cur = failed;
        else if (t.phase === "TRIGGERED") {
          const conf = tryConfirm(t, k, false);
          if (conf) cur = conf;
          else if (k - (t.breakIdx as number) > ctx.holdN + T.CONFIRM_PATIENCE) drop(k);
          else cur = t;
        } else if ((k > (t.confirmed as { idx: number }).idx && hi(c, k, s) >= f.target) || k - (t.breakIdx as number) > ctx.confLife) drop(k); // target reached (trade complete) or the setup is old
        else cur = t;
      } else if (k - (st.failed as { idx: number }).idx > ctx.failLife) drop(k, 2);
    }

    if (!cur && k >= cooldown && atrK > 0) {
      const px = cl(c, k, s);
      const R = ctx.priorMax(k);
      if (px > R + T.BREAK_BUFFER_ATR * atrK) {
        // a break with no coil recognised beforehand: still valid if the break itself is credible
        const bs = breakStats(ctx, k);
        if (bs.credible) {
          const baseLow = minLo(ctx, k - ctx.wb, k - 1);
          const p = planFor(R, baseLow, atrK, px);
          const f: Frozen = {
            id: `${s > 0 ? "U" : "D"}${c[k].time}`, s, level: R, atr: atrK, createdIdx: k, startedAsPre: false,
            ...p, baseLow, score: 50, factors: [], summary: "",
          };
          created.push(f);
          let t: SigState = { f, phase: "TRIGGERED", statusIdx: k, breakIdx: k, baseVol: bs.baseline, volApplicable: bs.volApplicable, volPeak: bs.volRatio, strength: bs.strength };
          t = tryConfirm(t, k, true) ?? t;
          cur = t;
        }
      } else {
        const ev = evaluatePre(ctx, k);
        if (ev?.setup) {
          const su = ev.setup;
          const f: Frozen = {
            id: `${s > 0 ? "U" : "D"}${c[k].time}`, s, level: su.level, atr: su.atr, createdIdx: k, startedAsPre: true,
            entry: su.entry, stop: su.stop, target: su.target, baseLow: su.baseLow,
            score: ev.score, factors: ev.factors, touches: su.touches, volumeRatio: su.volumeRatio, summary: su.summary,
          };
          created.push(f);
          cur = { f, phase: "PRE", statusIdx: k, baseVol: 0, volApplicable: su.volumeRatio !== undefined, volPeak: 0, strength: 0 };
        }
      }
    }
    states[k] = cur;
  }
  return { states, created };
}

// ---- no breakout yet: is it coiling under the level? --------------------------

type PreSetup = {
  level: number;
  atr: number;
  entry: number;
  stop: number;
  target: number;
  baseLow: number;
  touches: number;
  volumeRatio?: number;
  dist: number;
  summary: string;
};

type PreEvaluation = {
  factors: BreakoutFactor[]; // proximity + the applicable supporting tests
  passes: number;
  needed: number;
  score: number;
  setup: PreSetup | null; // null when the setup is rejected
};

/**
 * `full = false` (used while walking history) returns null as soon as a mandatory gate fails, which skips most of
 * the work on the vast majority of candles. `full = true` (explainPreBreakout) always evaluates every factor.
 */
function evaluatePre(ctx: Ctx, k: number, full = false): PreEvaluation | null {
  const { c, d, L, s, wb } = ctx;
  const atrNow = ctx.atr[k];
  if (!(atrNow > 0)) return null;
  const R = ctx.priorMax(k);
  const px = cl(c, k, s);
  const dist = R - px;
  const maxDist = Math.min(T.PRE_ABS_MAX_PCT * Math.abs(px), Math.max(T.PRE_MIN_DISTANCE_ATR * atrNow, T.PRE_DISTANCE_PCT * Math.abs(px)));
  if (!(dist > 0) || dist > maxDist) return null; // not under the level, or too far from it

  const levelReal = r2(s * R);
  const dirWord = s > 0 ? "resistance" : "support";

  // 1) proximity
  const distAtr = dist / atrNow;
  const proximity: BreakoutFactor = {
    key: "proximity", label: "Near the level", passed: true, applicable: true,
    score: clamp01(1 - (dist - T.PRE_FULL_DISTANCE_ATR * atrNow) / Math.max(1e-9, maxDist - T.PRE_FULL_DISTANCE_ATR * atrNow)),
    detail: "",
  };
  // Detail strings (number formatting is slow) are only built for readings that are shown: see fillDetails below.
  const fillDetails: (() => void)[] = [];
  fillDetails.push(() => {
    proximity.detail = `${((dist / Math.abs(px)) * 100).toFixed(2)}% (${distAtr.toFixed(1)}× ATR) ${s > 0 ? "below" : "above"} ${dirWord} ${fmt(levelReal)}`;
  });

  if (!full) {
    const e50 = ctx.e50[k];
    if (s > 0 ? !(c[k].close > e50) : !(c[k].close < e50)) return null; // counter-trend coil: mandatory gate failed
  }

  // 2) consolidation: volatility contracting, price coiling close to the level, and the lows holding up
  const atrShort = ctx.atr5[k];
  const atrLong = ctx.atr20[k];
  const contraction = atrLong > 0 ? atrShort / atrLong : 1;
  const band = Math.max(T.COIL_ATR * atrNow, T.COIL_PCT * Math.abs(px));
  let coil = 0;
  for (let i = k - wb + 1; i <= k; i++) {
    const p = s * c[i].close;
    if (p <= R && p >= R - band) coil++;
  }
  const coilShare = coil / wb;
  if (!full && coilShare < T.COIL_SHARE) return null; // mandatory gate failed (cheap test first)
  const bb = ctx.bb;
  const bw = (i: number) => (bb.upper[i] - bb.lower[i]) / bb.mid[i];
  const bwNow = bw(k);
  let bwPct = 1;
  {
    let below = 0;
    let total = 0;
    for (let i = Math.max(19, k - 59); i <= k; i++) {
      const v = bw(i);
      if (!Number.isFinite(v)) continue;
      total++;
      if (v <= bwNow) below++;
    }
    bwPct = total > 0 ? below / total : 1;
  }
  const half = Math.floor(wb / 2);
  const lowsEarly = minLo(ctx, k - wb + 1, k - half);
  const lowsLate = minLo(ctx, k - half + 1, k);
  const higherLows = lowsLate >= lowsEarly - T.HIGHER_LOW_TOLERANCE_ATR * atrNow;
  const squeeze = contraction <= T.CONTRACTION || bwPct <= T.SQUEEZE_PERCENTILE;
  const consolidation: BreakoutFactor = {
    key: "consolidation", label: "Consolidation", applicable: true,
    passed: coilShare >= T.COIL_SHARE && squeeze && higherLows,
    score: 0.35 * clamp01(coilShare / T.COIL_SHARE) + 0.25 * clamp01((1.1 - contraction) / 0.4) + 0.25 * clamp01((0.6 - bwPct) / 0.4) + 0.15 * (higherLows ? 1 : 0),
    detail: "",
  };
  fillDetails.push(() => {
    consolidation.detail = `${Math.round(coilShare * 100)}% of recent closes hugging the level, volatility ${Math.round(contraction * 100)}% of normal, tighter than ${Math.round((1 - bwPct) * 100)}% of the last 60 bars, lows ${higherLows ? "holding up" : "sagging"}`;
  });

  if (!full && !consolidation.passed) return null; // mandatory gate failed

  // 3) volume build-up (accumulation): rising volume with buyers (sellers, for downside) dominating
  const Wv = Math.max(3, Math.round(1.5 * d));
  const recentMean = meanVolume(ctx, k - Wv + 1, k);
  const baseMean = meanVolume(ctx, k - Wv - L + 1, k - Wv);
  const volApplicable = baseMean > 0 && recentMean > 0;
  let upVol = 0;
  let allVol = 0;
  for (let i = k - Wv + 1; i <= k; i++) {
    allVol += c[i].volume;
    if (s > 0 ? c[i].close >= c[i].open : c[i].close < c[i].open) upVol += c[i].volume;
  }
  const volRatio = volApplicable ? recentMean / baseMean : 0;
  const upShare = allVol > 0 ? upVol / allVol : 0;
  const volume: BreakoutFactor = {
    key: "volume", label: "Volume build-up", applicable: volApplicable,
    passed: volApplicable && ((volRatio >= T.VOLUME_BUILDUP && upShare >= T.UP_VOLUME_SHARE) || (volRatio >= 1 && upShare >= 0.6)),
    score: volApplicable ? 0.6 * clamp01((volRatio - 0.8) / 0.7) + 0.4 * clamp01((upShare - 0.4) / 0.3) : 0,
    detail: "",
  };
  fillDetails.push(() => {
    volume.detail = volApplicable ? `Recent volume ${volRatio.toFixed(2)}× the prior average, ${Math.round(upShare * 100)}% of it on ${s > 0 ? "up" : "down"} candles` : "No volume data for this instrument";
  });

  // 4) momentum: RSI in the healthy band and rising, MACD histogram improving, price supported by its EMAs
  const Wm = Math.max(3, Math.round(0.5 * d));
  const rsiNow = s > 0 ? ctx.rsi[k] : 100 - ctx.rsi[k];
  const rsiPrev = s > 0 ? ctx.rsi[k - Wm] : 100 - ctx.rsi[k - Wm];
  const hNow = ctx.hist[k] * s;
  const hPrev = ctx.hist[k - Wm] * s;
  const e20 = ctx.e20[k];
  const e50 = ctx.e50[k];
  const rsiOk = rsiNow >= T.RSI_LOW && rsiNow <= T.RSI_HIGH && rsiNow > rsiPrev;
  const macdOk = hNow > 0 || hNow > hPrev;
  const trendOk = s > 0 ? c[k].close > e20 && e20 > e50 : c[k].close < e20 && e20 < e50;
  const momentumPasses = [rsiOk, macdOk, trendOk].filter(Boolean).length;
  const momentum: BreakoutFactor = {
    key: "momentum", label: "Momentum", applicable: true, passed: momentumPasses >= 2, score: momentumPasses / 3,
    detail: "",
  };
  fillDetails.push(() => {
    momentum.detail = `RSI ${rsiNow.toFixed(0)} ${rsiNow > rsiPrev ? "rising" : "falling"}, MACD histogram ${hNow > hPrev ? "improving" : "weakening"}, ${trendOk ? "trading above" : "not above"} its 20/50 EMAs`.replace(/above/g, s > 0 ? "above" : "below");
  });

  // 5) structure: how many separate times has the level been tested?
  const tol = T.TOUCH_ATR * atrNow;
  const gap = Math.max(1, Math.round(d * 0.25));
  let touches = 0;
  let lastTouch = -Infinity;
  let firstTouch = -1;
  for (let i = Math.max(0, k + 1 - L); i <= k; i++) {
    if (hi(c, i, s) >= R - tol) {
      if (firstTouch < 0) firstTouch = i;
      if (i - lastTouch > gap) touches++;
      lastTouch = i;
    }
  }
  // a level only counts once it has stood for a while: the extreme of a steady trend is a moving target, not a level
  const minAge = Math.max(T.MIN_LEVEL_AGE_CANDLES, Math.round(T.MIN_LEVEL_AGE_DAYS * d));
  const levelAge = firstTouch >= 0 ? k - firstTouch : 0;
  const mature = levelAge >= minAge;
  const structure: BreakoutFactor = {
    key: "structure", label: `${s > 0 ? "Resistance" : "Support"} tested`, applicable: true, passed: touches >= T.MIN_TOUCHES && mature,
    score: (touches >= 3 ? 1 : touches === 2 ? 0.7 : 0.3) * (mature ? 1 : 0.5),
    detail: "",
  };
  fillDetails.push(() => {
    structure.detail = `${touches} separate test${touches === 1 ? "" : "s"} of ${fmt(levelReal)} in the last ${Math.round(L / d)} day${Math.round(L / d) === 1 ? "" : "s"}${mature ? "" : " (level is too new to trust)"}`;
  });

  // ---- decision ----
  // Mandatory: a tested level, a real coil, and price on the right side of its 50 EMA (no counter-trend coils).
  // Plus evidence of buying: volume building OR momentum turning (momentum alone when there is no volume data).
  const support = [consolidation, volume, momentum, structure].filter((f) => f.applicable);
  const passes = support.filter((f) => f.passed).length;
  const needed = volApplicable ? 3 : 2;
  const above50 = s > 0 ? c[k].close > e50 : c[k].close < e50;
  const hard = consolidation.passed && structure.passed && above50;
  const softOk = volApplicable ? volume.passed || momentum.passed : momentum.score >= 1 / 3;

  const all = [proximity, ...support];
  const weight = (f: BreakoutFactor) => WEIGHTS[f.key as keyof typeof WEIGHTS] ?? 0;
  const totalW = all.reduce((sum, f) => sum + weight(f), 0);
  const score = Math.round((100 * all.reduce((sum, f) => sum + weight(f) * f.score, 0)) / totalW);
  if (!hard || !softOk || score < T.MIN_SCORE) {
    if (full) fillDetails.forEach((fn) => fn());
    return { factors: all, passes, needed, score, setup: null };
  }
  fillDetails.forEach((fn) => fn());

  const baseLow = minLo(ctx, k - wb + 1, k);
  const p = planFor(R, baseLow, atrNow, px);
  const bits = [
    `${((dist / Math.abs(px)) * 100).toFixed(1)}% ${s > 0 ? "under" : "over"} ${dirWord} ${fmt(levelReal)} (${touches} tests)`,
    volume.passed ? `volume building ${volRatio.toFixed(1)}×` : null,
    consolidation.passed ? "tight consolidation" : null,
    momentum.passed ? "momentum turning up" : null,
  ].filter(Boolean);
  const setup: PreSetup = {
    level: R, atr: atrNow, ...p, baseLow, touches, volumeRatio: volApplicable ? volRatio : undefined, dist,
    summary: `${bits.join(" · ")}. Watch for a close ${s > 0 ? "above" : "below"} ${fmt(levelReal)}.`,
  };
  return { factors: all, passes, needed, score, setup };
}

// ---- turning a lifecycle state into the public analysis -----------------------------

function toAnalysis(ctx: Ctx, st: SigState, k: number): BreakoutAnalysis {
  const { c, s } = ctx;
  const f = st.f;
  const real = (v: number) => r2(s * v);
  const px = cl(c, k, s);
  const levelReal = real(f.level);
  const dirWord = dirWordOf(s);
  const side: "BUY" | "SELL" = s > 0 ? "BUY" : "SELL";

  const base = {
    direction: s as 1 | -1, level: levelReal, signalId: f.id, setupTime: c[f.createdIdx].time,
  };

  if (st.phase === "FAILED") {
    const fl = st.failed as NonNullable<SigState["failed"]>;
    const risk = fl.stop - fl.entry;
    return {
      ...base, status: "BREAKOUT_FAILED", score: fl.score,
      distancePct: ((px - f.level) / Math.abs(px)) * 100,
      ageCandles: k - (st.breakIdx as number), volumeRatio: st.volApplicable ? st.volPeak : undefined,
      factors: fl.factors, summary: fl.summary,
      signalTime: c[fl.idx].time, signalAge: k - fl.idx, phase: "failed", expiresInCandles: Math.max(0, ctx.failLife - (k - fl.idx) + 1),
      plan: {
        side: s > 0 ? "SELL" : "BUY", entry: real(fl.entry), stopLoss: real(fl.stop), target: real(fl.target),
        riskReward: r2((fl.entry - fl.target) / risk), entryType: "REVERSE", frozenAt: c[fl.idx].time,
        entryNote: "Reference only: a failed breakout is a warning to exit or avoid longs, not an order. Levels are fixed from the candle that failed.",
      },
    };
  }

  const risk = f.entry - f.stop;
  const liveRR = px > f.stop && f.target > px ? r2((f.target - px) / (px - f.stop)) : undefined;
  const planBase: BreakoutPlan = {
    side, entry: real(f.entry), stopLoss: real(f.stop), target: real(f.target), riskReward: r2((f.target - f.entry) / risk),
    entryType: "STOP", frozenAt: c[f.createdIdx].time, liveRiskReward: liveRR,
  };

  if (st.phase === "CONFIRMED") {
    const cf = st.confirmed as NonNullable<SigState["confirmed"]>;
    const ext = (px - f.entry) / f.atr;
    const extended = ext > T.EXTENDED_ATR;
    const zone = { low: Math.min(real(f.level), real(f.level + 0.5 * f.atr)), high: Math.max(real(f.level), real(f.level + 0.5 * f.atr)) };
    return {
      ...base, status: "BREAKOUT_CONFIRMED", score: cf.score,
      distancePct: ((px - f.level) / Math.abs(px)) * 100,
      ageCandles: k - (st.breakIdx as number), volumeRatio: st.volApplicable ? st.volPeak : undefined, touches: f.touches,
      factors: cf.factors,
      summary: `${cf.summary}${extended ? " Price is extended past the planned entry — wait for a retest rather than chasing." : ""}`,
      signalTime: c[cf.idx].time, signalAge: k - cf.idx, phase: "confirmed", expiresInCandles: Math.max(0, ctx.confLife - (k - (st.breakIdx as number)) + 1),
      plan: {
        ...planBase, entryZone: zone, extended,
        entryNote: extended
          ? `Price is ${ext.toFixed(1)}× ATR beyond the planned entry ${fmt(planBase.entry)}. Don't chase: wait for a pullback into ${fmt(zone.low)}–${fmt(zone.high)} or skip. Stop and target stay fixed.`
          : `Planned entry ${fmt(planBase.entry)} (just through ${fmt(levelReal)}); still within reach. Stop and target are fixed from the setup candle.`,
      },
    };
  }

  if (st.phase === "TRIGGERED") {
    return {
      ...base, status: "PRE_BREAKOUT", score: f.score, distancePct: ((px - f.level) / Math.abs(px)) * 100,
      ageCandles: k - (st.breakIdx as number), volumeRatio: st.volApplicable ? st.volPeak : undefined, touches: f.touches,
      factors: f.factors,
      summary: `Closed ${dirWord} ${fmt(levelReal)}${st.volApplicable ? ` on ${st.volPeak.toFixed(1)}× volume` : ""} — waiting for it to hold before confirming.`,
      signalTime: c[f.createdIdx].time, signalAge: k - f.createdIdx, phase: "triggered", expiresInCandles: Math.max(0, ctx.holdN + T.CONFIRM_PATIENCE - (k - (st.breakIdx as number)) + 1), holdCandlesLeft: Math.max(1, ctx.holdN - (k - (st.breakIdx as number))),
      plan: { ...planBase, entryNote: "The level has broken but the hold test is not complete: wait for confirmation. Entry, stop and target are already fixed." },
    };
  }

  const distPct = ((f.level - px) / Math.abs(px)) * 100;
  return {
    ...base, status: "PRE_BREAKOUT", score: f.score, distancePct: distPct, volumeRatio: f.volumeRatio, touches: f.touches,
    factors: f.factors, summary: f.summary,
    signalTime: c[f.createdIdx].time, signalAge: k - f.createdIdx, phase: "coiling", expiresInCandles: Math.max(0, ctx.preLife - (k - f.createdIdx) + 1),
    plan: { ...planBase, entryNote: `Buy-stop trigger ${fmt(planBase.entry)}: act only if price trades through it. Stop and target are fixed from the setup candle.` },
  };
}

// ---- public API ---------------------------------------------------------------------

function lifecycleFor(candles: Candle[], d: number, L: number, s: Sign) {
  const { value, len } = seriesMemo(candles, `breakout:${d}:${L}:${s}`, (base) => runLifecycle(base, d, L, s));
  return { value, len };
}

export function analyzeBreakout(candles: Candle[], opts: BreakoutOptions): BreakoutAnalysis | null {
  const win = resolveWindow(candles.length, opts);
  if (!win) return null;
  const pick = (s: Sign) => {
    const { value, len } = lifecycleFor(candles, win.d, win.L, s);
    const k = len - 1;
    const st = value.states[k];
    if (!st) return null;
    return toAnalysis(makeCtx(baseCandles(candles), win.d, win.L, s), st, k);
  };
  const up = pick(1);
  const down = pick(-1);
  if (up && down) {
    if (up.score !== down.score) return up.score > down.score ? up : down;
    return up.signalTime >= down.signalTime ? up : down;
  }
  return up ?? down;
}

const baseCandles = (c: Candle[]) => baseOf(c);

/** Every distinct signal the detector has created in this history, oldest first (used by the follow-through statistic). */
export function listBreakoutSignals(candles: Candle[], opts: BreakoutOptions): { id: string; direction: 1 | -1; createdIdx: number; level: number; startedAsPre: boolean }[] {
  const win = resolveWindow(candles.length, opts);
  if (!win) return [];
  const out: { id: string; direction: 1 | -1; createdIdx: number; level: number; startedAsPre: boolean }[] = [];
  for (const s of [1, -1] as Sign[]) {
    const { value, len } = lifecycleFor(candles, win.d, win.L, s);
    for (const f of value.created) if (f.createdIdx < len) out.push({ id: f.id, direction: s, createdIdx: f.createdIdx, level: r2(s * f.level), startedAsPre: f.startedAsPre });
  }
  return out.sort((a, b) => a.createdIdx - b.createdIdx);
}

/** Why a stock is / isn't a pre-breakout right now: the factor tests, even when the verdict is "no". Stateless -- looks only at the latest candle. */
export function explainPreBreakout(
  candles: Candle[],
  opts: BreakoutOptions,
  direction: 1 | -1 = 1
): { factors: BreakoutFactor[]; passes: number; needed: number; score: number; analysis: BreakoutAnalysis | null } | null {
  const win = resolveWindow(candles.length, opts);
  if (!win) return null;
  const ctx = makeCtx(baseCandles(candles), win.d, win.L, direction);
  const k = candles.length - 1;
  const ev = evaluatePre(ctx, k, true);
  if (!ev) return null;
  let analysis: BreakoutAnalysis | null = null;
  if (ev.setup) {
    const su = ev.setup;
    const f: Frozen = {
      id: `${direction > 0 ? "U" : "D"}${candles[k].time}`, s: direction, level: su.level, atr: su.atr, createdIdx: k, startedAsPre: true,
      entry: su.entry, stop: su.stop, target: su.target, baseLow: su.baseLow, score: ev.score, factors: ev.factors,
      touches: su.touches, volumeRatio: su.volumeRatio, summary: su.summary,
    };
    analysis = toAnalysis(ctx, { f, phase: "PRE", statusIdx: k, baseVol: 0, volApplicable: su.volumeRatio !== undefined, volPeak: 0, strength: 0 }, k);
  }
  return { factors: ev.factors, passes: ev.passes, needed: ev.needed, score: ev.score, analysis };
}

/** Candle indices at which a breakout was CONFIRMED (the status began on that candle): the only candles a backtest needs to look at. */
export function confirmationIndices(candles: Candle[], opts: BreakoutOptions): number[] {
  const win = resolveWindow(candles.length, opts);
  if (!win) return [];
  const out = new Set<number>();
  for (const s of [1, -1] as Sign[]) {
    const { value, len } = lifecycleFor(candles, win.d, win.L, s);
    for (let k = 0; k < len; k++) {
      const st = value.states[k];
      if (st && st.phase === "CONFIRMED" && st.statusIdx === k) out.add(k);
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}
