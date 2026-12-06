import type { Candle } from "@/types";
import {
  adxSeries, atrSeries, baseOf, emaSeries, macdSeries, rollingHighSeries, rollingLowSeries, rsiSeries, seriesMemo, supertrendUpSeries,
} from "@/lib/indicatorCache";

// ---------------------------------------------------------------------------
// Trend Rider -- a causal, stateful trend-opportunity engine.
//
// The old rule needed ADX > 23 AND a 9/21 EMA alignment AND Supertrend to agree on the very same candle,
// so it only spoke in the middle of mature, already-obvious trends. This engine instead:
//
//  1. SCORES trend quality 0-100 on every candle from nine independent kinds of evidence (EMA stack, ADX
//     with DI dominance, Supertrend, MACD, Kaufman efficiency ratio, swing structure, RSI regime, slope of
//     the 21 EMA, volume pressure). The efficiency ratio is what separates a genuine trend (price travelling
//     in a line) from a temporary move (price covering lots of ground but going nowhere).
//  2. Looks for THREE kinds of opportunity inside a qualifying trend:
//       TREND_START  a fresh trigger (Supertrend flip / 9-21 cross / DI cross / range breakout) in the last
//                    few candles, backed by a rising ADX -- catches trends early, before ADX 23.
//       PULLBACK     an established trend dipped into the 21 EMA value zone and has resumed.
//       TREND_RIDE   a strong, orderly trend that is not yet stretched.
//  3. Requires the trend context to have existed on the PREVIOUS candle too (no one-bar flickers).
//
// SIGNAL LIFECYCLE (same contract as Breakout Blitz): a signal is born on one candle; its entry, stop and
// target are computed once from that candle and FROZEN. It lives until its stop or target is hit, the trend
// breaks down, or it grows old; only then can a new signal (new id, new levels) appear. The lifecycle is
// computed by walking the candles forward using only candles[0..k] at step k and is memoised on the base
// array, so the state at any candle never changes when later candles arrive (no repainting).
// ---------------------------------------------------------------------------

export type TrendKind = "TREND_START" | "PULLBACK" | "TREND_RIDE";

export const TREND_KIND_LABELS: Record<TrendKind, string> = {
  TREND_START: "Trend Start",
  PULLBACK: "Trend Pullback",
  TREND_RIDE: "Trend Ride",
};

export type TrendFactor = { key: string; label: string; passed: boolean; score: number; detail: string };

export type TrendPlan = {
  side: "BUY" | "SELL";
  /** FROZEN: close of the signal candle (what a market-on-close / next-open entry would have paid) */
  entry: number;
  /** FROZEN: structural stop beyond the recent swing */
  stopLoss: number;
  /** FROZEN: entry +/- 2.0R (2.5R for the strongest trends). Trail the stop to ride beyond it. */
  target: number;
  riskReward: number;
  /** the 21 EMA / 9 EMA value zone: where a late entry on a pullback makes sense */
  entryZone?: { low: number; high: number };
  /** live advisory: chandelier-style trailing stop (3 ATR from the best price since entry). Not part of the fixed plan. */
  trailStop?: number;
  /** live advisory: price is already more than 1.5 ATR beyond the entry -- don't chase */
  extended?: boolean;
  /** live advisory: reward / risk if entering at the latest close */
  liveRiskReward?: number;
  /** live advisory: how far price has travelled from entry, in multiples of the planned risk (negative = against) */
  progressR?: number;
  entryNote?: string;
  frozenAt?: number;
};

export type TrendAnalysis = {
  kind: TrendKind;
  direction: 1 | -1;
  /** 0-100 trend quality when the signal was issued */
  score: number;
  adx: number;
  /** Kaufman efficiency ratio 0-1 (1 = perfectly straight) */
  efficiency: number;
  factors: TrendFactor[];
  plan: TrendPlan;
  summary: string;
  signalId: string;
  /** candle time the signal (and its trade levels) was issued */
  signalTime: number;
  /** candles since it was issued (0 = on the latest candle) */
  signalAge: number;
};

export type TrendOptions = { candlesPerDay: number };

export type TrendSnapshot = {
  direction: 1 | -1;
  score: number;
  adx: number;
  efficiency: number;
  /** which gates the stronger side is currently failing, in plain language */
  missing: string[];
};

// ---- thresholds ------------------------------------------------------------------
export const TR = {
  MIN_CANDLES: 60,
  ADX_FLOOR: 15, // below this there is no trend worth riding
  ADX_START: 16,
  ADX_PULLBACK: 18,
  ADX_RIDE: 22,
  ER_MIN: 0.2, // efficiency ratio floor (scaled down slightly on very short candles)
  ER_RIDE: 0.3,
  ER_STRONG: 0.42,
  START_SCORE: 55,
  PULLBACK_SCORE: 60,
  RIDE_SCORE: 68,
  PERSIST_SLACK: 12, // the previous candle must have scored within this of the threshold
  EXIT_SCORE: 38, // trend considered over after two candles below this
  MAX_EXTENSION_ATR: 2.5, // never open a new signal further than this from the 21 EMA...
  STRONG_MAX_EXTENSION_ATR: 4.5, // ...unless the trend is exceptionally strong and orderly (it may never revisit the 21 EMA)
  MAX_FAST_EXTENSION_ATR: 2.0, // ...and never when price is stretched from the 9 EMA, i.e. in a blow-off rather than riding the trend
  RIDE_MAX_EXTENSION_ATR: 2.0,
  RSI_CAP: 82,
  STOP_ATR_MIN: 1.2,
  STOP_ATR_MAX: 3.0,
  RR: 2.0,
  RR_STRONG: 2.5,
  STRONG_SCORE: 75,
  EXTENDED_ATR: 1.5,
  ER_LONG_MIN: 0.18, // efficiency over three times the normal window
  SLOPE50_MIN_ATR: 0.2, // the 50 EMA must have moved this many ATRs with the trend over the structure window
  MAX_WHIPSAWS: 4, // closes crossing the 21 EMA within two structure windows (established trends)
  START_ER_LONG_FACTOR: 0.6, // trend starts need this share of ER_LONG_MIN
  MAX_WHIPSAWS_START: 3, // ...and within one structure window (trend starts)
  LIFE_DAYS: 8,
} as const;

const WEIGHTS = { stack: 18, adx: 17, supertrend: 10, macd: 9, efficiency: 16, structure: 12, rsi: 6, slope: 7, volume: 5 } as const;
const W_TOTAL = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const clamp01 = (n: number) => clamp(n, 0, 1);
const r2 = (n: number) => Math.round(n * 100) / 100;
const fmt = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Sign = 1 | -1;

// ---- per-series features (computed once per base array, shared by both directions) ------------

type Features = {
  n: number;
  d: number;
  M: number; // structure window
  S: number; // slope window
  erLen: number;
  erMin: number;
  e9: ArrayLike<number>;
  e21: ArrayLike<number>;
  e50: ArrayLike<number>;
  adx: ArrayLike<number>;
  pdi: ArrayLike<number>;
  mdi: ArrayLike<number>;
  st: ArrayLike<number>;
  macd: ArrayLike<number>;
  hist: ArrayLike<number>;
  rsi: ArrayLike<number>;
  atr: ArrayLike<number>;
  er: Float64Array;
  erL: Float64Array;
  rHigh: ArrayLike<number>;
  rLow: ArrayLike<number>;
  /** prefix sums of signed volume (up candles +, down candles -) and absolute volume */
  sv: Float64Array;
  av: Float64Array;
};

function buildFeatures(base: Candle[], d: number): Features {
  const n = base.length;
  const M = clamp(Math.round(d * 3), 10, 40);
  const erLen = clamp(Math.round(d * 1.5), 8, 20);
  const { adx, plusDI, minusDI } = adxSeries(base);
  const m = macdSeries(base);
  const er = new Float64Array(n).fill(NaN);
  const step = new Float64Array(n);
  for (let i = 1; i < n; i++) step[i] = Math.abs(base[i].close - base[i - 1].close);
  const pre = new Float64Array(n);
  for (let i = 1; i < n; i++) pre[i] = pre[i - 1] + step[i];
  for (let i = erLen; i < n; i++) {
    const path = pre[i] - pre[i - erLen];
    er[i] = path > 0 ? Math.abs(base[i].close - base[i - erLen].close) / path : 0;
  }
  const erL = new Float64Array(n).fill(NaN);
  const LL = erLen * 3;
  for (let i = LL; i < n; i++) {
    const path = pre[i] - pre[i - LL];
    erL[i] = path > 0 ? Math.abs(base[i].close - base[i - LL].close) / path : 0;
  }
  const sv = new Float64Array(n);
  const av = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = base[i].volume;
    sv[i] = (i ? sv[i - 1] : 0) + (base[i].close >= base[i].open ? v : -v);
    av[i] = (i ? av[i - 1] : 0) + v;
  }
  return {
    n, d, M, S: clamp(d, 3, 10), erLen,
    erMin: d >= 40 ? TR.ER_MIN * 0.85 : TR.ER_MIN,
    e9: emaSeries(base, 9), e21: emaSeries(base, 21), e50: emaSeries(base, 50),
    adx, pdi: plusDI, mdi: minusDI, st: supertrendUpSeries(base),
    macd: m.macdLine, hist: m.histogram, rsi: rsiSeries(base), atr: atrSeries(base, 14),
    er, erL, rHigh: rollingHighSeries(base, M), rLow: rollingLowSeries(base, M), sv, av,
  };
}

// ---- trend scoring ------------------------------------------------------------------

type Parts = { stack: number; adx: number; supertrend: number; macd: number; efficiency: number; structure: number; rsi: number; slope: number; volume: number };

function partsAt(base: Candle[], F: Features, k: number, s: Sign): Parts | null {
  const atr = F.atr[k];
  if (!(atr > 0) || !Number.isFinite(F.adx[k]) || !Number.isFinite(F.er[k]) || k < F.M * 2) return null;
  const c = base[k].close;
  const full = s * (c - F.e21[k]) > 0 && s * (F.e21[k] - F.e50[k]) > 0;
  const part = s * (F.e9[k] - F.e21[k]) > 0 && s * (c - F.e50[k]) > 0;
  const stack = full ? 1 : part ? 0.6 : 0;

  const di = s * (F.pdi[k] - F.mdi[k]);
  const a = F.adx[k];
  const rising = k >= 3 && a - F.adx[k - 3] > 0.5;
  let adxScore = 0;
  if (di > 0) adxScore = a >= 25 ? 1 : a >= 20 ? 0.8 : a >= 18 ? 0.65 : a >= 15 && rising ? 0.45 : a >= 12 && rising ? 0.2 : 0;

  const stUp = F.st[k] === 1;
  const supertrend = (s > 0) === stUp ? 1 : 0;

  const h = s * F.hist[k];
  const ml = s * F.macd[k];
  const macd = h > 0 && ml > 0 ? 1 : h > 0 ? 0.6 : ml > 0 ? 0.3 : 0;

  const efficiency = clamp01((F.er[k] - 0.12) / 0.28);

  // swing structure: higher highs AND higher lows (mirrored for downtrends) versus the window before
  const hiNow = s > 0 ? F.rHigh[k] : -F.rLow[k];
  const hiPrev = s > 0 ? F.rHigh[k - F.M] : -F.rLow[k - F.M];
  const loNow = s > 0 ? F.rLow[k] : -F.rHigh[k];
  const loPrev = s > 0 ? F.rLow[k - F.M] : -F.rHigh[k - F.M];
  const structure = ((hiNow > hiPrev ? 1 : 0) + (loNow > loPrev ? 1 : 0)) / 2;

  const rs = s > 0 ? F.rsi[k] : 100 - F.rsi[k];
  const rsi = rs >= 50 && rs <= 72 ? 1 : rs > 72 && rs <= 80 ? 0.6 : rs >= 45 && rs < 50 ? 0.3 : 0;

  const slope = clamp01((s * (F.e21[k] - F.e21[k - F.S])) / atr / 0.4);

  const W = 10;
  const tot = F.av[k] - F.av[k - W];
  let volume = 0.5; // no volume data (indices): neutral
  if (tot > 0) {
    const p = (s * (F.sv[k] - F.sv[k - W])) / tot;
    volume = p >= 0.2 ? 1 : p >= 0 ? 0.5 : 0;
  }
  return { stack, adx: adxScore, supertrend, macd, efficiency, structure, rsi, slope, volume };
}

const scoreOf = (p: Parts) =>
  Math.round(
    (100 * (WEIGHTS.stack * p.stack + WEIGHTS.adx * p.adx + WEIGHTS.supertrend * p.supertrend + WEIGHTS.macd * p.macd + WEIGHTS.efficiency * p.efficiency +
      WEIGHTS.structure * p.structure + WEIGHTS.rsi * p.rsi + WEIGHTS.slope * p.slope + WEIGHTS.volume * p.volume)) / W_TOTAL
  );

// ---- lifecycle ----------------------------------------------------------------------

type Sig = {
  id: string;
  s: Sign;
  kind: TrendKind;
  createdIdx: number;
  atr: number;
  entry: number; // signed
  stop: number;
  target: number;
  score: number;
  adx: number;
  er: number;
  factors: TrendFactor[];
  summary: string;
  zoneLo: number; // signed
  zoneHi: number;
  belowCount: number; // consecutive weak candles, for the trend-over exit
};

type Lifecycle = { states: (Sig | null)[]; scores: Int16Array };

const lowS = (c: Candle, s: Sign) => (s > 0 ? c.low : -c.high);
const highS = (c: Candle, s: Sign) => (s > 0 ? c.high : -c.low);

function factorList(p: Parts, F: Features, k: number, s: Sign): TrendFactor[] {
  const up = s > 0;
  const rs = up ? F.rsi[k] : 100 - F.rsi[k];
  return [
    { key: "stack", label: "EMA alignment", passed: p.stack >= 1, score: p.stack, detail: p.stack >= 1 ? `Price, 21 and 50 EMA stacked ${up ? "bullish" : "bearish"}` : p.stack > 0 ? "9 EMA leads the 21 and price is on the right side of the 50 EMA (early alignment)" : "EMAs are not aligned with this direction" },
    { key: "adx", label: "Trend strength (ADX/DI)", passed: p.adx >= 0.65, score: p.adx, detail: `ADX ${F.adx[k].toFixed(0)}${k >= 3 && F.adx[k] > F.adx[k - 3] ? " and rising" : ""}, ${s * (F.pdi[k] - F.mdi[k]) > 0 ? "directional pressure agrees" : "directional pressure disagrees"}` },
    { key: "supertrend", label: "Supertrend", passed: p.supertrend >= 1, score: p.supertrend, detail: p.supertrend >= 1 ? `Supertrend ${up ? "up" : "down"}` : "Supertrend points the other way" },
    { key: "macd", label: "MACD", passed: p.macd >= 0.6, score: p.macd, detail: `MACD histogram ${s * F.hist[k] > 0 ? "supports" : "does not support"} the move` },
    { key: "efficiency", label: "Efficiency (real trend vs noise)", passed: p.efficiency >= 0.5, score: p.efficiency, detail: `Price travelled ${Math.round(F.er[k] * 100)}% in a straight line over ${F.erLen} candles` },
    { key: "structure", label: "Swing structure", passed: p.structure >= 1, score: p.structure, detail: p.structure >= 1 ? `${up ? "Higher highs and higher lows" : "Lower highs and lower lows"}` : p.structure > 0 ? "Only one of highs / lows is stepping with the trend" : "No stepping highs/lows" },
    { key: "rsi", label: "RSI regime", passed: p.rsi >= 0.6, score: p.rsi, detail: `RSI ${F.rsi[k].toFixed(0)} (${rs > 72 ? "strong but stretched" : rs >= 50 ? "healthy for the trend" : "weak for the trend"})` },
    { key: "slope", label: "21 EMA slope", passed: p.slope >= 0.5, score: p.slope, detail: p.slope >= 0.5 ? "The 21 EMA is clearly sloping with the trend" : "The 21 EMA is flat" },
    { key: "volume", label: "Volume pressure", passed: p.volume >= 0.5, score: p.volume, detail: p.volume === 0.5 && F.av[k] - F.av[k - 10] <= 0 ? "No volume data (neutral)" : p.volume >= 1 ? "Volume leans with the trend" : p.volume > 0 ? "Volume neutral" : "Volume leans against the trend" },
  ];
}

function whipsaws(base: Candle[], F: Features, k: number, window: number): number {
  let n = 0;
  for (let j = k - window + 1; j <= k; j++) if ((base[j].close - F.e21[j]) * (base[j - 1].close - F.e21[j - 1]) < 0) n++;
  return n;
}

function runLifecycle(base: Candle[], d: number, s: Sign): Lifecycle {
  const n = base.length;
  const F = buildFeatures(base, d);
  const parts: (Parts | null)[] = new Array(n).fill(null);
  const scores = new Int16Array(n).fill(-1);
  for (let k = 0; k < n; k++) {
    const p = partsAt(base, F, k, s);
    if (p) {
      parts[k] = p;
      scores[k] = scoreOf(p);
    }
  }
  const states: (Sig | null)[] = new Array(n).fill(null);
  const FRESH = clamp(Math.round(d * 0.5), 3, 6);
  const PB = clamp(Math.round(d * 0.8), 3, 8);
  const SW = clamp(Math.round(d * 1.2), 5, 14);
  const LIFE = clamp(Math.round(TR.LIFE_DAYS * d), 20, 150);
  let cur: Sig | null = null;
  let cooldown = 0;

  const aligned = (j: number) => (s > 0) === (F.st[j] === 1);

  for (let k = Math.max(F.M * 2, 55); k < n; k++) {
    const atr = F.atr[k];
    const bar = base[k];
    const px = s * bar.close;
    if (cur) {
      const sg: Sig = cur;
      const weak = scores[k] >= 0 && scores[k] < TR.EXIT_SCORE ? sg.belowCount + 1 : 0;
      const trendBroken = (!aligned(k) && px < s * F.e21[k] - 0.25 * atr) || weak >= 2;
      if (lowS(bar, s) <= sg.stop) {
        cur = null;
        cooldown = k + 4;
      } else if (highS(bar, s) >= sg.target) {
        cur = null;
        cooldown = k + 2;
      } else if (trendBroken || k - sg.createdIdx > LIFE) {
        cur = null;
        cooldown = k + 3;
      } else if (weak !== sg.belowCount) cur = { ...sg, belowCount: weak };
    }

    if (!cur && k >= cooldown && parts[k] && atr > 0) {
      const p = parts[k] as Parts;
      const score = scores[k];
      const adx = F.adx[k];
      const er = F.er[k];
      const di = s * (F.pdi[k] - F.mdi[k]);
      const rsS = s > 0 ? F.rsi[k] : 100 - F.rsi[k];
      const extAtr = (px - s * F.e21[k]) / atr; // signed distance above the 21 EMA in ATRs (trend direction)
      const rising = k >= 2 && adx >= F.adx[k - 2] - 0.3;
      // trend context must already have been in place on the previous candle(s): a one-bar spike is not a trend
      const needPrev = (j: number) => scores[k - j] >= Math.min(TR.START_SCORE, TR.PULLBACK_SCORE) - TR.PERSIST_SLACK;
      const persisted = k > 2 && needPrev(1);
      const persistedStart = persisted && needPrev(2) && needPrev(3);
      // "genuine trend vs temporary move" guards that look beyond the last few candles:
      // Established-trend signals (pullback / ride) must show net progress over ~3x the window, a 50 EMA leaning with us and
      // no repeated 21 EMA whipsaws. A trend START is by definition emerging from a base, so it is judged on a lighter version:
      // some net progress and calm behaviour over just the recent window.
      const slope50 = (s * (F.e50[k] - F.e50[k - F.M])) / atr;
      const wsaws = whipsaws(base, F, k, 2 * F.M);
      const wsawsRecent = whipsaws(base, F, k, F.M);
      const longOk = F.erL[k] >= TR.ER_LONG_MIN && slope50 >= TR.SLOPE50_MIN_ATR && wsaws <= TR.MAX_WHIPSAWS;
      const startOk = F.erL[k] >= TR.ER_LONG_MIN * TR.START_ER_LONG_FACTOR && wsawsRecent <= TR.MAX_WHIPSAWS_START;
      const exceptional = er >= TR.ER_STRONG && adx >= 25;
      const fastExt = (px - s * F.e9[k]) / atr;
      const stretched = extAtr > (exceptional ? TR.STRONG_MAX_EXTENSION_ATR : TR.MAX_EXTENSION_ATR) || fastExt > TR.MAX_FAST_EXTENSION_ATR;
      const baseOk = (longOk || startOk) && di > 0 && px > s * F.e50[k] && adx >= TR.ADX_FLOOR && er >= F.erMin && rsS < TR.RSI_CAP && persisted && !stretched;

      let kind: TrendKind | null = null;
      let why = "";
      if (baseOk) {
        // 1) a fresh trigger in the last few candles
        if (startOk && persistedStart && score >= TR.START_SCORE && adx >= TR.ADX_START && rising && p.stack > 0) {
          for (let j = k - FRESH + 1; j <= k && !kind; j++) {
            if (j < 1) continue;
            const stFlip = aligned(j) && !aligned(j - 1);
            const emaX = s * (F.e9[j] - F.e21[j]) > 0 && s * (F.e9[j - 1] - F.e21[j - 1]) <= 0;
            const diX = s * (F.pdi[j] - F.mdi[j]) > 0 && s * (F.pdi[j - 1] - F.mdi[j - 1]) <= 0;
            const prevHi = s > 0 ? F.rHigh[j - 1] : -F.rLow[j - 1];
            const brk = s * base[j].close > prevHi;
            if (stFlip) { kind = "TREND_START"; why = "Supertrend flipped with the trend"; }
            else if (emaX) { kind = "TREND_START"; why = "9 EMA crossed through the 21 EMA"; }
            else if (diX) { kind = "TREND_START"; why = "directional pressure (DI) crossed in favour"; }
            else if (brk) { kind = "TREND_START"; why = `closed through the ${F.M}-candle ${s > 0 ? "high" : "low"}`; }
          }
        }
        // 2) an established trend that dipped into the 21 EMA zone and resumed
        if (!kind && longOk && score >= TR.PULLBACK_SCORE && adx >= TR.ADX_PULLBACK && p.stack >= 1 && extAtr <= TR.RIDE_MAX_EXTENSION_ATR) {
          let touched = false;
          for (let j = k - PB; j <= k; j++) {
            const low = lowS(base[j], s);
            if (low <= s * F.e21[j] + 0.35 * F.atr[j] && low >= s * F.e50[j] - 0.5 * F.atr[j]) { touched = true; break; }
          }
          const prevHighS = highS(base[k - 1], s);
          const range = bar.high - bar.low;
          const closeStrength = range > 0 ? (s > 0 ? (bar.close - bar.low) / range : (bar.high - bar.close) / range) : 0.5;
          const resumed = px > s * F.e9[k] && (px > prevHighS || (closeStrength >= 0.6 && s * (bar.close - bar.open) > 0));
          if (touched && resumed) { kind = "PULLBACK"; why = "pulled back into the 21 EMA zone and resumed"; }
        }
        // 3) a strong, orderly trend that is not yet stretched
        if (!kind && longOk && score >= TR.RIDE_SCORE && adx >= TR.ADX_RIDE && er >= TR.ER_RIDE * (d >= 40 ? 0.85 : 1) && aligned(k) && p.stack >= 1 &&
            extAtr >= 0 && (exceptional || extAtr <= TR.RIDE_MAX_EXTENSION_ATR) && rsS >= 52 && rsS <= 80 && (rising || adx >= 25)) {
          kind = "TREND_RIDE"; why = "orderly, strong trend that is not yet stretched";
        }
      }

      if (kind) {
        const entry = px;
        let swing = Infinity;
        for (let j = k - SW + 1; j <= k; j++) swing = Math.min(swing, lowS(base[j], s));
        const risk = clamp(entry - (swing - 0.25 * atr), TR.STOP_ATR_MIN * atr, TR.STOP_ATR_MAX * atr);
        const rr = score >= TR.STRONG_SCORE ? TR.RR_STRONG : TR.RR;
        const zA = s * F.e21[k];
        const zB = s * F.e9[k];
        cur = {
          id: `${s > 0 ? "U" : "D"}${bar.time}`, s, kind, createdIdx: k, atr, entry, stop: entry - risk, target: entry + rr * risk,
          score, adx, er, factors: factorList(p, F, k, s),
          summary: `${s > 0 ? "Uptrend" : "Downtrend"}: ${why}. Trend score ${score}/100, ADX ${adx.toFixed(0)}, ${Math.round(er * 100)}% efficient.`,
          zoneLo: Math.min(zA, zB), zoneHi: Math.max(zA, zB), belowCount: 0,
        };
      }
    }
    states[k] = cur;
  }
  return { states, scores };
}

// ---- public API ------------------------------------------------------------------

function toAnalysis(base: Candle[], F: Features, sg: Sig, k: number): TrendAnalysis {
  const s = sg.s;
  const real = (v: number) => r2(s * v);
  const px = s * base[k].close;
  const risk = sg.entry - sg.stop;
  const progressR = (px - sg.entry) / risk;
  const ext = (px - sg.entry) / sg.atr;
  const extended = ext > TR.EXTENDED_ATR;
  let best = -Infinity;
  for (let j = sg.createdIdx; j <= k; j++) best = Math.max(best, highS(base[j], s));
  const trail = best - 3 * (F.atr[k] > 0 ? F.atr[k] : sg.atr);
  const zone = { low: Math.min(real(sg.zoneLo), real(sg.zoneHi)), high: Math.max(real(sg.zoneLo), real(sg.zoneHi)) };
  const entryR = real(sg.entry);
  return {
    kind: sg.kind, direction: s, score: sg.score, adx: sg.adx, efficiency: sg.er, factors: sg.factors, summary: sg.summary,
    signalId: sg.id, signalTime: base[sg.createdIdx].time, signalAge: k - sg.createdIdx,
    plan: {
      side: s > 0 ? "BUY" : "SELL", entry: entryR, stopLoss: real(sg.stop), target: real(sg.target), riskReward: r2((sg.target - sg.entry) / risk),
      entryZone: zone, trailStop: real(Math.max(trail, sg.stop)), extended, progressR: r2(progressR),
      liveRiskReward: px > sg.stop && sg.target > px ? r2((sg.target - px) / (px - sg.stop)) : undefined,
      frozenAt: base[sg.createdIdx].time,
      entryNote: extended
        ? `Price is ${ext.toFixed(1)}× ATR beyond the signal price ${fmt(entryR)}. Don't chase: wait for a pullback into ${fmt(zone.low)}–${fmt(zone.high)}. Stop and target stay fixed; trail the stop to lock in gains.`
        : `Signal price ${fmt(entryR)} (close of the signal candle). Stop and target are fixed from that candle; trail the stop once in profit.`,
    },
  };
}

export function analyzeTrend(candles: Candle[], opts: TrendOptions): TrendAnalysis | null {
  if (candles.length < TR.MIN_CANDLES) return null;
  const d = Math.max(1, Math.round(opts.candlesPerDay));
  const base = baseOf(candles);
  let best: TrendAnalysis | null = null;
  for (const s of [1, -1] as Sign[]) {
    const { value, len } = seriesMemo(candles, `trend:${d}:${s}`, (b) => runLifecycle(b, d, s));
    const k = len - 1;
    const sg = value.states[k];
    if (!sg) continue;
    const a = toAnalysis(base, featuresFor(candles, d), sg, k);
    if (!best || a.signalTime > best.signalTime) best = a;
  }
  return best;
}

function featuresFor(candles: Candle[], d: number): Features {
  return seriesMemo(candles, `trendF:${d}`, (b) => buildFeatures(b, d)).value;
}

/** Every distinct trend signal in this history, oldest first (for tests / diagnostics). */
export function listTrendSignals(candles: Candle[], opts: TrendOptions): { id: string; direction: 1 | -1; kind: TrendKind; createdIdx: number }[] {
  if (candles.length < TR.MIN_CANDLES) return [];
  const d = Math.max(1, Math.round(opts.candlesPerDay));
  const out: { id: string; direction: 1 | -1; kind: TrendKind; createdIdx: number }[] = [];
  for (const s of [1, -1] as Sign[]) {
    const { value, len } = seriesMemo(candles, `trend:${d}:${s}`, (b) => runLifecycle(b, d, s));
    let prev: string | null = null;
    for (let k = 0; k < len; k++) {
      const sg = value.states[k];
      if (sg && sg.id !== prev) out.push({ id: sg.id, direction: s, kind: sg.kind, createdIdx: sg.createdIdx });
      prev = sg?.id ?? null;
    }
  }
  return out.sort((a, b) => a.createdIdx - b.createdIdx);
}

/** Where the trend picture stands right now when there is no live signal: which side is stronger and what it is missing. */
export function trendSnapshot(candles: Candle[], opts: TrendOptions): TrendSnapshot | null {
  if (candles.length < TR.MIN_CANDLES) return null;
  const d = Math.max(1, Math.round(opts.candlesPerDay));
  const F = featuresFor(candles, d);
  const k = candles.length - 1;
  const base = baseOf(candles);
  let best: { s: Sign; score: number } | null = null;
  for (const s of [1, -1] as Sign[]) {
    const p = partsAt(base, F, k, s);
    if (!p) continue;
    const sc = scoreOf(p);
    if (!best || sc > best.score) best = { s, score: sc };
  }
  if (!best) return null;
  const s = best.s;
  const atr = F.atr[k];
  const px = s * base[k].close;
  const missing: string[] = [];
  if (best.score < TR.START_SCORE) missing.push(`trend score ${best.score}/100 is below ${TR.START_SCORE}`);
  if (F.adx[k] < TR.ADX_FLOOR) missing.push(`ADX ${F.adx[k].toFixed(0)} is below ${TR.ADX_FLOOR}`);
  if (F.er[k] < F.erMin) missing.push(`price is choppy (efficiency ${Math.round(F.er[k] * 100)}% < ${Math.round(F.erMin * 100)}%)`);
  if (s * (F.pdi[k] - F.mdi[k]) <= 0) missing.push("directional pressure (DI) disagrees");
  if (!(px > s * F.e50[k])) missing.push("price is on the wrong side of the 50 EMA");
  if (F.erL[k] < TR.ER_LONG_MIN || (atr > 0 && (s * (F.e50[k] - F.e50[k - F.M])) / atr < TR.SLOPE50_MIN_ATR)) missing.push("no sustained progress over the longer window (still range-bound)");
  if (whipsaws(base, F, k, 2 * F.M) > TR.MAX_WHIPSAWS) missing.push("price keeps whipsawing across the 21 EMA");
  const exceptional = F.er[k] >= TR.ER_STRONG && F.adx[k] >= 25;
  if (atr > 0 && ((px - s * F.e21[k]) / atr > (exceptional ? TR.STRONG_MAX_EXTENSION_ATR : TR.MAX_EXTENSION_ATR) || (px - s * F.e9[k]) / atr > TR.MAX_FAST_EXTENSION_ATR)) missing.push("price is stretched far from its moving averages (wait for a pullback)");
  return { direction: s, score: best.score, adx: F.adx[k], efficiency: F.er[k], missing };
}

/** Candle indices at which a trend signal was issued: the only candles a backtest needs to look at. */
export function trendIssueIndices(candles: Candle[], opts: TrendOptions): number[] {
  return Array.from(new Set(listTrendSignals(candles, opts).map((s) => s.createdIdx))).sort((a, b) => a - b);
}
