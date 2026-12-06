import {
  Stock,
  ScanResult,
  ScanFilters,
  IndicatorKey,
  AIStrategyKey,
  Signal,
  Timeframe,
  StockAnalysis,
  BreakoutInfo,
  Candle,
  HistoricalEdge,
} from "@/types";
import { getUniverse } from "./mockData";
import {
  marketRegime,
  groupedVoteScore,
  signalPersists,
  atrBasedStops,
  qualityAdjustedConfidence,
  INDICATOR_GROUPS,
} from "./signalQuality";
import { computeHistoricalEdge, BacktestableSignal, SignalGenerator } from "./historicalEdge";
import { Granularity, GRANULARITIES, defaultGranularity, tradingDaysToCandles } from "./granularity";
import { detectBreakout, detectVolumeSpike, detectGap, supportResistance } from "./indicators";
import { analyzeBreakout, confirmationIndices, BREAKOUT_LABELS, BreakoutAnalysis } from "./breakout/analyze";
import { preBreakoutFollowThrough, pooledFollowThrough } from "./breakout/followThrough";
import { estimateBreakoutTiming } from "./breakout/timing";
import { analyzeTrend, trendSnapshot, trendIssueIndices, TREND_KIND_LABELS, TrendAnalysis } from "./trend/rider";
import {
  closesOf,
  smaSeries,
  emaSeries,
  rsiSeries,
  rocSeries,
  atrSeries,
  vwapSeries,
  supertrendUpSeries,
  macdSeries,
  bollingerSeries,
  adxSeries,
  prefixOf,
} from "./indicatorCache";

// ---------------------------------------------------------------------------
// MARKET DATA + SCANNING ENGINE
//
// getQuotes() calls /api/market/quotes?granularity=1h|5m, which resolves
// each equity through the provider chain in lib/providers/ (Yahoo Finance +
// optional paid providers), falling back to mock data per-symbol on
// failure. runScan() is the actual scanning pipeline: for every stock in
// the universe it evaluates the selected technical indicators and/or AI
// strategy modules, and returns only the stocks that produced an
// actionable BUY/SELL/WATCH signal. Every lookback window, stop/target
// distance, and volatility threshold below is derived from the stock's own
// `granularity` field via lib/granularity.ts -- nothing is hardcoded to
// assume hourly candles anymore, so adding a third granularity later means
// adding one entry to GRANULARITIES, not auditing this whole file again.
// ---------------------------------------------------------------------------

type QuotesResult = { stocks: Stock[]; providers: string[]; scannedAt: string };

const quoteCache = new Map<Granularity, QuotesResult & { fetchedAt: number }>();
const quoteInFlight = new Map<Granularity, Promise<QuotesResult>>();
const CACHE_TTL_MS = 20_000;

/**
 * Client-side quote loader. Several components ask for quotes at mount time
 * (ticker tape, all-stocks table, scan) -- concurrent calls share one request,
 * and results are cached briefly. Falls back to simulated data if the API is
 * unreachable, so the UI still works offline (rows are badged "Sim").
 */
export async function getQuotes(
  granularity: Granularity = defaultGranularity(),
  forceRefresh = false
): Promise<QuotesResult> {
  const cached = quoteCache.get(granularity);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return { stocks: cached.stocks, providers: cached.providers, scannedAt: cached.scannedAt };
  }
  const pending = quoteInFlight.get(granularity);
  if (pending) return pending;

  const request = (async (): Promise<QuotesResult> => {
    try {
      const res = await fetch(`/api/market/quotes?granularity=${granularity}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data: { stocks: Stock[]; providersConfigured: string[]; scannedAt: string } = await res.json();
      if (!Array.isArray(data.stocks) || data.stocks.length === 0) throw new Error("empty payload");
      const result = { stocks: data.stocks, providers: data.providersConfigured, scannedAt: data.scannedAt };
      quoteCache.set(granularity, { ...result, fetchedAt: Date.now() });
      return result;
    } catch {
      return { stocks: getUniverse(granularity), providers: ["Simulated"], scannedAt: new Date().toISOString() };
    } finally {
      quoteInFlight.delete(granularity);
    }
  })();
  quoteInFlight.set(granularity, request);
  return request;
}

export const INDICATOR_LABELS: Record<IndicatorKey, string> = {
  RSI: "RSI",
  MACD: "MACD",
  EMA_CROSS: "EMA Crossover (9/21)",
  SMA_CROSS: "SMA Crossover (20/50)",
  SUPERTREND: "Supertrend",
  VWAP: "VWAP",
  BOLLINGER: "Bollinger Bands",
  ATR: "ATR (Volatility)",
  ADX: "ADX (Trend Strength)",
  MA_CROSS: "Moving Average Cross (50/200)",
  VOLUME_SPIKE: "Volume Spike",
  PRICE_ACTION: "Price Action",
  SUPPORT_RESISTANCE: "Support & Resistance",
  BREAKOUT: "Breakout Detection",
  GAP: "Gap Up / Gap Down",
  MOMENTUM: "Momentum",
  TREND_STRENGTH: "Trend Strength",
};

export const AI_STRATEGY_LABELS: Record<AIStrategyKey, { label: string; description: string }> = {
  TREND_RIDER: { label: "Trend Rider", description: "AI trend-following — detects strong trends early and rides momentum." },
  BREAKOUT_BLITZ: { label: "Breakout Blitz", description: "Spots stocks coiling under resistance BEFORE they break out (Pre-Breakout), confirms volume-backed breakouts, and flags ones that failed." },
  TREND_INVERTER: { label: "Trend Inverter", description: "Contrarian — finds exhausted trends and reversal setups." },
};

function round(n: number) {
  return Math.round(n * 100) / 100;
}

function riskRewardLabel(entry: number, stopLoss: number, target: number): string {
  const risk = Math.abs(entry - stopLoss);
  const reward = Math.abs(target - entry);
  if (risk === 0) return "—";
  return `1 : ${round(reward / risk).toFixed(1)}`;
}

// --- shared signal generators -----------------------------------------------------
//
// These two functions are the single source of truth for "does this stock
// fire a signal right now" -- runScan() calls them live, and
// lib/historicalEdge.ts calls them on truncated candle slices to backtest
// the exact same logic against history. There's no separate "backtest
// version" of the rules to drift out of sync with the live ones.

type GeneratedSignal = {
  breakout?: BreakoutAnalysis;
  trend?: TrendAnalysis;
  signal: Signal;
  entry: number;
  stopLoss: number;
  target: number;
  timeframe: Timeframe;
  confidence: number;
  reason: string;
  entryTiming: string;
  exitTiming: string;
};

const CONTRARIAN_STRATEGIES: ReadonlySet<AIStrategyKey> = new Set<AIStrategyKey>(["TREND_INVERTER"]);
/**
 * Strategies that bring their own trend context and persistence (a signal lifecycle with frozen levels).
 * The coarse regime gate (price vs EMA50 vs EMA200) lags badly at trend turns, so applying it on top would
 * throw away exactly the early trend starts Trend Rider exists to catch; the regime only adjusts confidence.
 */
const SELF_QUALIFYING_STRATEGIES: ReadonlySet<AIStrategyKey> = new Set<AIStrategyKey>(["TREND_RIDER"]);

const CANDLE_SECONDS: Record<Granularity, number> = { "1h": 3600, "5m": 300 };

/**
 * The candles a signal may be judged on: closed candles only. A live feed's last candle is still forming, and a
 * forming candle's close and volume change every tick -- judging it would make classifications flicker (repaint)
 * until the candle ends. The live price is still available as stock.ltp for display.
 */
export function closedCandles(stock: Stock, nowSec = Date.now() / 1000): Candle[] {
  const n = stock.candles.length;
  if (stock.dataSource !== "live" || n < 2) return stock.candles;
  const last = stock.candles[n - 1];
  return last.time + CANDLE_SECONDS[stock.granularity] > nowSec ? prefixOf(stock.candles, n - 1) : stock.candles;
}

export function generateAIStrategySignal(stock: Stock, key: AIStrategyKey): GeneratedSignal | null {
  const out = evaluateAIStrategy(stock, key);
  if (!out.applicable) return null;
  // Breakout Blitz also reports WATCH-level alerts (Pre-Breakout / Breakout Failed); other strategies don't.
  if (out.signal === "WATCH" && !out.breakout) return null;

  // Fix 1: regime gate. Contrarian strategies are exempt: Trend Inverter exists
  // to SELL exhausted uptrends and BUY exhausted downtrends, so a rule that
  // blocks counter-trend signals discards every one of its signals (it did --
  // the strategy could never return a result). Their confidence still gets no
  // regime bonus (see qualityAdjustedConfidence), so they rank below
  // trend-aligned signals, and the [REGIME] tag in the reason makes the
  // counter-trend nature visible.
  const regime = marketRegime(stock);
  if (!CONTRARIAN_STRATEGIES.has(key) && !SELF_QUALIFYING_STRATEGIES.has(key)) {
    if (out.signal === "BUY"  && regime === "DOWNTREND") return null;
    if (out.signal === "SELL" && regime === "UPTREND")   return null;
  }

  if (out.signal === "WATCH" && out.breakout) {
    const bo = out.breakout;
    // a setup pointing against the prevailing trend is much less likely to work: don't raise it
    if (bo.status === "PRE_BREAKOUT" && ((bo.direction > 0 && regime === "DOWNTREND") || (bo.direction < 0 && regime === "UPTREND"))) return null;
    return {
      signal: "WATCH", entry: bo.plan.entry, stopLoss: bo.plan.stopLoss, target: bo.plan.target,
      timeframe: out.timeframe, confidence: out.confidence, reason: "[" + regime + "] " + out.reason,
      entryTiming: out.entryTiming, exitTiming: out.exitTiming, breakout: bo,
    };
  }

  // Fix 3: persistence (breakout and trend signals carry their own lifecycle: a hold test / trend-context-on-previous-candle rule)
  const reqDir: 1 | -1 = out.signal === "BUY" ? 1 : -1;
  const ownLifecycle = Boolean(out.breakout || out.trend);
  const persisted = ownLifecycle || signalPersists(
    stock,
    (closes) => {
      const ps = { ...stock, candles: prefixOf(stock.candles, closes.length), ltp: closes[closes.length - 1] };
      const po = evaluateAIStrategy(ps, key);
      if (!po.applicable || po.signal === "WATCH") return 0;
      return po.signal === "BUY" ? 1 : -1;
    },
    reqDir, 2
  );
  if (!persisted && out.timeframe !== "Intraday") return null;

  // Fix 2: ATR stops (breakout and trend signals carry their own FROZEN plan: it never follows the live price)
  const fixedPlan = out.breakout?.plan ?? out.trend?.plan;
  const stops = fixedPlan ? { stopLoss: fixedPlan.stopLoss, target: fixedPlan.target } : atrBasedStops(stock, reqDir);

  // Fix 6: quality confidence
  const regimeStrength = (regime === "UPTREND" && out.signal === "BUY") || (regime === "DOWNTREND" && out.signal === "SELL")
    ? "aligned" : regime === "SIDEWAYS" ? "neutral" : "against";
  const confidence = out.breakout
    ? Math.round(Math.min(95, Math.max(45, out.confidence + (regimeStrength === "aligned" ? 4 : regimeStrength === "against" ? -8 : 0))))
    : out.trend
    ? Math.round(Math.min(95, Math.max(40, out.confidence + (regimeStrength === "aligned" ? 3 : regimeStrength === "against" ? -5 : 0))))
    : qualityAdjustedConfidence({
        groupsAgree: 2, totalGroupsChecked: 3, netMargin: 2,
        regimeStrength, persistent: persisted, isLive: stock.dataSource === "live",
      });

  return {
    breakout: out.breakout,
    trend: out.trend,
    signal: out.signal,
    entry: fixedPlan ? fixedPlan.entry : stock.ltp,
    stopLoss: stops.stopLoss,
    target: stops.target,
    timeframe: out.timeframe,
    confidence,
    reason: "[" + regime + "] " + out.reason,
    entryTiming: out.entryTiming,
    exitTiming: out.exitTiming,
  };
}

function generateIndicatorVoteSignal(stock: Stock, indicators: IndicatorKey[]): GeneratedSignal | null {
  const activeIndicators = indicators.length > 0 ? indicators : (["RSI", "MACD", "EMA_CROSS"] as IndicatorKey[]);

  // Fix 1: regime gate first (cheap)
  const regime = marketRegime(stock);

  const rawVotes = activeIndicators.map((key) => {
    const result = evaluateIndicator(stock, key);
    return { key, vote: result.vote, note: result.note };
  });

  // Fix 5: require DIFFERENT indicator groups
  const { direction, groupsAgree, netMargin } = groupedVoteScore(rawVotes, 2);
  if (direction === 0) return null;

  const signal: Signal = direction === 1 ? "BUY" : "SELL";

  // Fix 1 & 4: block against regime
  if (signal === "BUY"  && regime === "DOWNTREND") return null;
  if (signal === "SELL" && regime === "UPTREND")   return null;

  // Fix 3: multi-candle persistence
  const reqDir: 1 | -1 = direction;
  const persisted = signalPersists(
    stock,
    (closes) => {
      const ps = { ...stock, candles: prefixOf(stock.candles, closes.length), ltp: closes[closes.length - 1] };
      const pv = activeIndicators.map((key) => {
        const r = evaluateIndicator(ps, key);
        return { key, vote: r.vote, note: r.note };
      });
      return groupedVoteScore(pv, 2).direction;
    },
    reqDir, 2
  );
  if (!persisted) return null;

  // Fix 2: ATR-based stops
  const stops = atrBasedStops(stock, reqDir);

  const intradayBias  = activeIndicators.some(k => k === "VOLUME_SPIKE" || k === "BREAKOUT" || k === "GAP");
  const positionalBias = activeIndicators.some(k => k === "MA_CROSS" || k === "SUPPORT_RESISTANCE");
  const timeframe: Timeframe = intradayBias ? "Intraday" : positionalBias ? "Positional" : "Swing";
  const topReasons = rawVotes.filter(v => v.vote !== 0).map(v => v.note).slice(0, 3).join("; ");
  const totalGroups = new Set(activeIndicators.map(k => INDICATOR_GROUPS[k] ?? "STRUCTURE")).size;

  // Fix 6: quality-adjusted confidence
  const regimeStrength = (signal === "BUY" && regime === "UPTREND") || (signal === "SELL" && regime === "DOWNTREND")
    ? "aligned" : regime === "SIDEWAYS" ? "neutral" : "against";
  const confidence = qualityAdjustedConfidence({
    groupsAgree, totalGroupsChecked: totalGroups, netMargin,
    regimeStrength, persistent: true, isLive: stock.dataSource === "live",
  });

  return {
    signal,
    entry: stock.ltp,
    stopLoss: stops.stopLoss,
    target: stops.target,
    timeframe,
    confidence,
    reason: "[" + regime + "] " + (topReasons || "Cross-group indicator agreement"),
    entryTiming: signal === "BUY"
      ? "Enter on next candle open — regime and multiple indicator groups aligned"
      : "Enter short on next candle open — regime and multiple indicator groups aligned",
    exitTiming: "Exit at ATR-based target or stop; reassess if regime changes",
  };
}

function toBacktestable(gen: GeneratedSignal | null, granularity: Granularity, price: number): BacktestableSignal | null {
  if (!gen || gen.signal === "WATCH") return null; // alerts (pre-breakout / failed) aren't trades to backtest
  let entry = gen.entry;
  const issuedAge = gen.breakout?.signalAge ?? gen.trend?.signalAge;
  if (issuedAge !== undefined) {
    // Lifecycle signals stay "live" for many candles with frozen levels. A backtest must count each one ONCE, on the
    // candle it was issued, and fill it at a price actually available then: the trigger if price has not gone past it,
    // otherwise the close (never a better price than the market offered).
    if (issuedAge !== 0) return null;
    entry = gen.signal === "BUY" ? Math.max(gen.entry, price) : Math.min(gen.entry, price);
  }
  const HORIZON_TRADING_DAYS: Record<Timeframe, number> = { Intraday: 4 / 6, Swing: 5, Positional: 15 };
  const horizonCandles = tradingDaysToCandles(granularity, HORIZON_TRADING_DAYS[gen.timeframe]);
  return { signal: gen.signal, entry, stopLoss: gen.stopLoss, target: gen.target, horizonCandles };
}

/** how much history each strategy really needs before the backtest may start asking it for signals */
function strategyWarmup(key: AIStrategyKey, g: Granularity): number | undefined {
  if (key === "BREAKOUT_BLITZ") return breakoutLookbackDays(g) * tradingDaysToCandles(g, 1) + 35;
  if (key === "TREND_RIDER") return 75;
  return undefined;
}

function aiStrategySignalGenerator(key: AIStrategyKey, g: Granularity): SignalGenerator {
  const gen: SignalGenerator = (asOf) => toBacktestable(generateAIStrategySignal(asOf, key), asOf.granularity, asOf.ltp);
  gen.warmup = strategyWarmup(key, g);
  // lifecycle strategies only ever issue a signal on identifiable candles: let the backtest look only there
  const perDay = tradingDaysToCandles(g, 1);
  if (key === "BREAKOUT_BLITZ") gen.candidates = (st) => confirmationIndices(st.candles, { candlesPerDay: perDay, lookbackDays: breakoutLookbackDays(g) });
  if (key === "TREND_RIDER") gen.candidates = (st) => trendIssueIndices(st.candles, { candlesPerDay: perDay });
  return gen;
}

function indicatorVoteSignalGenerator(indicators: IndicatorKey[]): SignalGenerator {
  return (asOf) => toBacktestable(generateIndicatorVoteSignal(asOf, indicators), asOf.granularity, asOf.ltp);
}

// --- technical indicator voting --------------------------------------------------

function evaluateIndicator(stock: Stock, key: IndicatorKey): { vote: number; note: string } {
  const closes = closesOf(stock.candles);
  const cfg = GRANULARITIES[stock.granularity];
  if (stock.candles.length < 2) return { vote: 0, note: "Insufficient history" };
  // Converts "N trading days" into this stock's actual candle count, so a
  // lookback window means the same real-world span on 1h or 5m candles.
  const days = (n: number) => tradingDaysToCandles(stock.granularity, n);

  switch (key) {
    case "RSI": {
      const series = rsiSeries(stock.candles);
      const last = series[series.length - 1];
      if (!Number.isFinite(last)) return { vote: 0, note: "RSI: insufficient history" };
      if (last < 32) return { vote: 1, note: `RSI ${last.toFixed(1)} oversold` };
      if (last > 68) return { vote: -1, note: `RSI ${last.toFixed(1)} overbought` };
      return { vote: 0, note: `RSI ${last.toFixed(1)} neutral` };
    }
    case "MACD": {
      const { macdLine, signalLine } = macdSeries(stock.candles);
      const i = macdLine.length - 1;
      const crossUp = macdLine[i - 1] <= signalLine[i - 1] && macdLine[i] > signalLine[i];
      const crossDown = macdLine[i - 1] >= signalLine[i - 1] && macdLine[i] < signalLine[i];
      if (crossUp) return { vote: 1, note: "MACD bullish crossover" };
      if (crossDown) return { vote: -1, note: "MACD bearish crossover" };
      return { vote: macdLine[i] > signalLine[i] ? 1 : -1, note: "MACD trend" };
    }
    case "EMA_CROSS": {
      const fast = emaSeries(stock.candles, 9);
      const slow = emaSeries(stock.candles, 21);
      const i = fast.length - 1;
      if (fast[i] > slow[i] && fast[i - 1] <= slow[i - 1]) return { vote: 1, note: "9/21 EMA bullish cross" };
      if (fast[i] < slow[i] && fast[i - 1] >= slow[i - 1]) return { vote: -1, note: "9/21 EMA bearish cross" };
      return { vote: fast[i] > slow[i] ? 1 : -1, note: "EMA trend aligned" };
    }
    case "SMA_CROSS": {
      const fast = smaSeries(stock.candles, 20);
      const slow = smaSeries(stock.candles, 50);
      const i = fast.length - 1;
      if (Number.isNaN(slow[i])) return { vote: 0, note: "Not enough history for 50 SMA" };
      if (fast[i] > slow[i] && fast[i - 1] <= slow[i - 1]) return { vote: 1, note: "20/50 SMA bullish cross" };
      if (fast[i] < slow[i] && fast[i - 1] >= slow[i - 1]) return { vote: -1, note: "20/50 SMA bearish cross" };
      return { vote: fast[i] > slow[i] ? 1 : -1, note: "SMA trend aligned" };
    }
    case "MA_CROSS": {
      const fast = smaSeries(stock.candles, 50);
      const slow = smaSeries(stock.candles, 200);
      const i = fast.length - 1;
      if (Number.isNaN(slow[i])) return { vote: 0, note: "Not enough history for 200 SMA" };
      if (fast[i] > slow[i] && fast[i - 1] <= slow[i - 1]) return { vote: 1, note: "Golden cross (50/200)" };
      if (fast[i] < slow[i] && fast[i - 1] >= slow[i - 1]) return { vote: -1, note: "Death cross (50/200)" };
      return { vote: fast[i] > slow[i] ? 1 : -1, note: "Long-term MA trend aligned" };
    }
    case "SUPERTREND": {
      const trend = supertrendUpSeries(stock.candles);
      const last = trend[trend.length - 1] === 1 ? "UP" : "DOWN";
      return last === "UP" ? { vote: 1, note: "Supertrend bullish" } : { vote: -1, note: "Supertrend bearish" };
    }
    case "VWAP": {
      const series = vwapSeries(stock.candles);
      const last = series[series.length - 1];
      if (!Number.isFinite(last)) return { vote: 0, note: "VWAP unavailable (no volume data)" };
      return stock.ltp > last
        ? { vote: 1, note: `Price above VWAP ${last.toFixed(1)}` }
        : { vote: -1, note: `Price below VWAP ${last.toFixed(1)}` };
    }
    case "BOLLINGER": {
      const { upper, lower } = bollingerSeries(stock.candles);
      const i = closes.length - 1;
      if (closes[i] <= lower[i]) return { vote: 1, note: "Touching lower band" };
      if (closes[i] >= upper[i]) return { vote: -1, note: "Touching upper band" };
      return { vote: 0, note: "Inside bands" };
    }
    case "ATR": {
      const series = atrSeries(stock.candles);
      const last = series[series.length - 1];
      if (!Number.isFinite(last)) return { vote: 0, note: "ATR: insufficient history" };
      const pctOfPrice = (last / stock.ltp) * 100;
      // Threshold comes from GRANULARITIES[stock.granularity].atrElevatedPct
      // -- volatility scales roughly with sqrt(time), so a 5-min bar's ATR
      // is naturally much smaller than an hourly bar's, and the threshold
      // that counts as "elevated" needs to shrink correspondingly.
      // Volatility has no direction of its own, so (like ADX / Volume Spike)
      // an elevated reading votes with the prevailing move instead of always
      // voting bullish.
      return pctOfPrice > cfg.atrElevatedPct
        ? { vote: stock.changePct >= 0 ? 1 : -1, note: `ATR elevated at ${pctOfPrice.toFixed(2)}% of price` }
        : { vote: 0, note: `ATR normal at ${pctOfPrice.toFixed(2)}% of price` };
    }
    case "ADX": {
      const { adx: series } = adxSeries(stock.candles);
      const last = series[series.length - 1];
      if (Number.isNaN(last)) return { vote: 0, note: "Insufficient history" };
      return last > 25
        ? { vote: stock.changePct >= 0 ? 1 : -1, note: `ADX ${last.toFixed(0)} — strong trend` }
        : { vote: 0, note: `ADX ${last.toFixed(0)} — weak/no trend` };
    }
    case "VOLUME_SPIKE": {
      const spike = detectVolumeSpike(stock.candles, days(20));
      return spike
        ? { vote: stock.changePct >= 0 ? 1 : -1, note: "Volume > 1.8x average" }
        : { vote: 0, note: "Normal volume" };
    }
    case "PRICE_ACTION": {
      const last = stock.candles[stock.candles.length - 1];
      const bullish = last.close > last.open;
      return bullish ? { vote: 1, note: "Bullish candle" } : { vote: -1, note: "Bearish candle" };
    }
    case "SUPPORT_RESISTANCE": {
      const { support, resistance } = supportResistance(stock.candles, days(30));
      const distToRes = Math.abs(stock.ltp - resistance) / stock.ltp;
      const distToSup = Math.abs(stock.ltp - support) / stock.ltp;
      if (distToSup < 0.01) return { vote: 1, note: `Near support ${support.toFixed(1)}` };
      if (distToRes < 0.01) return { vote: -1, note: `Near resistance ${resistance.toFixed(1)}` };
      return { vote: 0, note: "Mid-range" };
    }
    case "BREAKOUT": {
      const isBreak = detectBreakout(stock.candles, days(20));
      return isBreak ? { vote: 1, note: "Breakout above recent 20-day high" } : { vote: 0, note: "No breakout" };
    }
    case "GAP": {
      const { gapPct, direction } = detectGap(stock.candles);
      if (direction === "UP") return { vote: 1, note: `Gap up ${gapPct}%` };
      if (direction === "DOWN") return { vote: -1, note: `Gap down ${gapPct}%` };
      return { vote: 0, note: "No significant gap" };
    }
    case "MOMENTUM": {
      const series = rocSeries(stock.candles, days(10));
      const last = series[series.length - 1];
      if (Number.isNaN(last)) return { vote: 0, note: "Insufficient history" };
      if (last > 1.5) return { vote: 1, note: `+${last.toFixed(1)}% momentum (~10 trading days)` };
      if (last < -1.5) return { vote: -1, note: `${last.toFixed(1)}% momentum (~10 trading days)` };
      return { vote: 0, note: "Flat momentum" };
    }
    case "TREND_STRENGTH": {
      const { adx: series } = adxSeries(stock.candles);
      const last = series[series.length - 1];
      if (Number.isNaN(last)) return { vote: 0, note: "Insufficient history" };
      const vote = last > 20 ? (stock.changePct >= 0 ? 1 : -1) : 0;
      return { vote, note: `Trend strength ${last.toFixed(0)}/100` };
    }
    default:
      return { vote: 0, note: "" };
  }
}

// --- AI strategy modules ------------------------------------------------------------

type AIStrategyOutput = {
  breakout?: BreakoutAnalysis;
  trend?: TrendAnalysis;
  applicable: boolean;
  signal: Signal;
  confidence: number;
  reason: string;
  entryTiming: string;
  exitTiming: string;
  timeframe: Timeframe;
};

/** 5-minute scalping looks at the last few sessions' highs; the hourly swing mode uses 20 trading days. */
const breakoutLookbackDays = (g: Granularity) => (g === "5m" ? 5 : 20);

/** follow-through statistics + the "when might it break out" estimate for a breakout reading */
function withBreakoutExtras(stock: Stock, b: BreakoutInfo, pooled?: NonNullable<import("./breakout/followThrough").FollowThrough["pooled"]> | null): BreakoutInfo {
  const opts = { candlesPerDay: tradingDaysToCandles(stock.granularity, 1), lookbackDays: breakoutLookbackDays(stock.granularity) };
  const candles = closedCandles(stock);
  let out: BreakoutInfo = b;
  if (b.status === "PRE_BREAKOUT") {
    const own = preBreakoutFollowThrough(candles, opts);
    const ft = own ? { ...own, pooled: pooled ?? undefined } : pooled ? { occurrences: 0, brokeOut: 0, rate: 0, horizonCandles: 0, pooled } : null;
    out = { ...b, followThrough: ft };
  }
  const timing = estimateBreakoutTiming(candles, b, out.followThrough, stock.granularity);
  return timing ? { ...out, timing } : out;
}

function breakoutConfidence(a: BreakoutAnalysis): number {
  return Math.round(Math.min(92, Math.max(45, 35 + 0.6 * a.score)));
}

/** Trend quality drives confidence; a signal that is stale (old) or already well in profit is worth less to someone acting now. */
function trendConfidence(a: TrendAnalysis): number {
  let c = 38 + 0.55 * a.score + (a.kind === "PULLBACK" ? 3 : 0);
  if (a.plan.extended) c -= 6;
  if ((a.plan.progressR ?? 0) >= 1.2) c -= 6;
  c -= Math.min(6, a.signalAge * 0.4);
  return Math.round(Math.min(93, Math.max(45, c)));
}

function evaluateAIStrategy(stock: Stock, key: AIStrategyKey): AIStrategyOutput {
  const days = (n: number) => tradingDaysToCandles(stock.granularity, n);

  switch (key) {
    case "TREND_RIDER": {
      // Scores trend quality on nine kinds of evidence and looks for three kinds of opportunity (fresh trend start,
      // pullback resumption, orderly ride), each with a FROZEN entry / stop / target. See lib/trend/rider.ts.
      const candles = closedCandles(stock);
      const a = analyzeTrend(candles, { candlesPerDay: days(1) });
      if (!a) {
        const snap = trendSnapshot(candles, { candlesPerDay: days(1) });
        const lean = snap ? `${snap.direction > 0 ? "Bullish" : "Bearish"} lean, trend score ${snap.score}/100` : "Not enough history";
        const missing = snap && snap.missing.length > 0 ? `: ${snap.missing.join("; ")}` : "";
        return { applicable: true, signal: "WATCH", confidence: 40, reason: `No trend signal — ${lean}${missing}`, entryTiming: "Wait for a qualifying trend start, pullback or orderly trend", exitTiming: "—", timeframe: "Swing" };
      }
      const confidence = trendConfidence(a);
      const p = a.plan;
      return {
        applicable: true, signal: p.side, confidence, trend: a,
        reason: `${TREND_KIND_LABELS[a.kind]}: ${a.summary}`,
        entryTiming: p.extended
          ? `Signal price ${p.entry.toFixed(2)} is behind the market — wait for a pullback into ${p.entryZone?.low.toFixed(2)}–${p.entryZone?.high.toFixed(2)} rather than chasing`
          : a.kind === "PULLBACK" ? "Enter at the signal price or next candle open: the pullback has already resumed" : "Enter at the signal price or next candle open",
        exitTiming: `Fixed stop ${p.stopLoss.toFixed(2)} / target ${p.target.toFixed(2)}; trail the stop (now ${p.trailStop?.toFixed(2)}) and exit fully on a trend flip`,
        timeframe: "Swing",
      };
    }
    case "BREAKOUT_BLITZ": {
      // Looks for stocks BEFORE they break out (coiling under a tested resistance with volume
      // building and momentum turning up), confirms real breakouts, and flags ones that failed.
      // See lib/breakout/analyze.ts for the tests and thresholds.
      const a = analyzeBreakout(closedCandles(stock), { candlesPerDay: days(1), lookbackDays: breakoutLookbackDays(stock.granularity) });
      if (!a) {
        return { applicable: true, signal: "WATCH", confidence: 40, reason: "No breakout setup: nothing is coiling under resistance and there is no recent breakout", entryTiming: "Wait for price to build a base under resistance", exitTiming: "—", timeframe: "Intraday" };
      }
      const confidence = breakoutConfidence(a);
      const lvl = a.level.toFixed(2);
      if (a.status === "BREAKOUT_CONFIRMED") {
        return {
          applicable: true, signal: a.plan.side, confidence, breakout: a,
          reason: `${BREAKOUT_LABELS[a.status]}: ${a.summary}`,
          entryTiming: "Enter on a retest of the breakout level, or on the next strong candle if it keeps holding",
          exitTiming: `Exit if price closes back through ${lvl}; otherwise trail a stop`,
          timeframe: "Intraday",
        };
      }
      if (a.status === "PRE_BREAKOUT") {
        return {
          applicable: true, signal: "WATCH", confidence, breakout: a,
          reason: `${BREAKOUT_LABELS[a.status]}: ${a.summary}`,
          entryTiming: `Trigger: a close ${a.direction > 0 ? "above" : "below"} ${lvl} on rising volume`,
          exitTiming: `Stop ${a.plan.stopLoss.toFixed(2)}, first target ${a.plan.target.toFixed(2)}`,
          timeframe: "Intraday",
        };
      }
      return {
        applicable: true, signal: "WATCH", confidence, breakout: a,
        reason: `${BREAKOUT_LABELS[a.status]}: ${a.summary}`,
        entryTiming: `Avoid ${a.direction > 0 ? "long" : "short"} entries while price is back inside ${lvl}`,
        exitTiming: a.direction > 0 ? "Exit longs that were taken on the breakout" : "Exit shorts that were taken on the breakdown",
        timeframe: "Intraday",
      };
    }
    case "TREND_INVERTER": {
      const rsiVals = rsiSeries(stock.candles);
      const rsiLast = rsiVals[rsiVals.length - 1];
      const { support, resistance } = supportResistance(stock.candles, days(30));
      const nearResistance = Math.abs(stock.ltp - resistance) / stock.ltp < 0.015;
      const nearSupport = Math.abs(stock.ltp - support) / stock.ltp < 0.015;
      const roc = rocSeries(stock.candles, days(10));
      const rocPrev = roc[roc.length - days(4) - 1] ?? roc[roc.length - 1];
      const rocLast = roc[roc.length - 1];
      const decelerating = !Number.isNaN(rocPrev) && Math.abs(rocLast) < Math.abs(rocPrev);

      const fadeShort = rsiLast > 68 && nearResistance && decelerating;
      const fadeLong = rsiLast < 32 && nearSupport && decelerating;

      if (!fadeShort && !fadeLong) {
        return { applicable: true, signal: "WATCH", confidence: 42, reason: `RSI ${Number.isFinite(rsiLast) ? rsiLast.toFixed(0) : "—"} without a confirmed exhaustion setup yet`, entryTiming: "Wait for a reversal candle near support/resistance", exitTiming: "—", timeframe: "Swing" };
      }
      return {
        applicable: true,
        signal: fadeLong ? "BUY" : "SELL",
        confidence: Math.min(92, 58 + Math.abs(rsiLast - 50) * 0.9),
        reason: `RSI ${rsiLast.toFixed(0)} extreme near ${fadeLong ? "support" : "resistance"} with decelerating momentum — signs of an exhausted ${fadeLong ? "downtrend" : "uptrend"}`,
        entryTiming: "Enter on the first confirmed reversal candle (e.g. bullish/bearish engulfing)",
        exitTiming: "Exit at target, or immediately if the prior trend resumes",
        timeframe: "Swing",
      };
    }
  }
}

// --- main scan pipeline ---------------------------------------------------------------

const SCAN_YIELD_EVERY = 6; // stocks between event-loop yields, so the UI stays responsive mid-scan

export async function runScan(
  filters: ScanFilters,
  granularity: Granularity = defaultGranularity(),
  options: { signal?: AbortSignal } = {}
): Promise<{ results: ScanResult[]; providers: string[]; scannedAt: string }> {
  const { signal } = options;
  const { stocks: universe, providers, scannedAt } = await getQuotes(granularity);

  const results: ScanResult[] = [];
  const nowLabel = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

  let processed = 0;
  let pooledFT: ReturnType<typeof pooledFollowThrough> | undefined; // computed lazily, once per scan
  for (const stock of universe) {
    if (processed++ % SCAN_YIELD_EVERY === 0) {
      if (signal?.aborted) throw new DOMException("Scan aborted", "AbortError");
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    if (stock.candles.length < 35) continue; // basic sanity floor (e.g. a newly-listed stock) -- separate from the deeper warmup used by computeHistoricalEdge above

    if (filters.aiStrategies.length > 0) {
      // AI strategy path: each selected strategy produces its own full result.
      for (const key of filters.aiStrategies) {
        const gen = generateAIStrategySignal(stock, key);
        if (!gen) continue;

        const strategyUsed = AI_STRATEGY_LABELS[key].label;
        // Per-stock backtest -- this stock's own history only, not pooled
        // across the universe, so different stocks correctly show different
        // hit rates instead of one shared number duplicated everywhere.
        const isAlert = gen.signal === "WATCH"; // pre-breakout / failed: not a trade, so no trade backtest
        const edge = isAlert ? undefined : computeHistoricalEdge([stock], aiStrategySignalGenerator(key, stock.granularity));
        // how often did past pre-breakout setups (this stock's own, and every scanned stock's) actually break out, and how fast?
        if (key === "BREAKOUT_BLITZ" && pooledFT === undefined) {
          pooledFT = pooledFollowThrough(universe, { candlesPerDay: tradingDaysToCandles(granularity, 1), lookbackDays: breakoutLookbackDays(granularity) });
        }
        const breakout: BreakoutInfo | undefined = gen.breakout ? withBreakoutExtras(stock, gen.breakout, pooledFT) : undefined;

        results.push({
          stock,
          signal: gen.signal,
          entry: gen.entry,
          stopLoss: gen.stopLoss,
          target: gen.target,
          riskReward: riskRewardLabel(gen.entry, gen.stopLoss, gen.target),
          confidence: Math.round(gen.confidence),
          strategyUsed,
          reason: gen.reason,
          entryTiming: gen.entryTiming,
          exitTiming: gen.exitTiming,
          timeframe: gen.timeframe,
          time: nowLabel,
          historicalEdge: edge,
          breakout,
          trend: gen.trend,
        });
      }
      continue;
    }

    // Indicator voting path
    const activeIndicators = filters.indicators.length > 0 ? filters.indicators : (["RSI", "MACD", "EMA_CROSS"] as IndicatorKey[]);
    const gen = generateIndicatorVoteSignal(stock, activeIndicators);
    if (!gen) continue;

    const strategyUsed = activeIndicators.map((k) => INDICATOR_LABELS[k]).join(" + ");
    const edge = computeHistoricalEdge([stock], indicatorVoteSignalGenerator(activeIndicators));

    results.push({
      stock,
      signal: gen.signal,
      entry: gen.entry,
      stopLoss: gen.stopLoss,
      target: gen.target,
      riskReward: riskRewardLabel(gen.entry, gen.stopLoss, gen.target),
      confidence: gen.confidence,
      strategyUsed,
      reason: gen.reason,
      entryTiming: gen.entryTiming,
      exitTiming: gen.exitTiming,
      timeframe: gen.timeframe,
      time: nowLabel,
      historicalEdge: edge,
    });
  }

  // Pool each strategy's backtest over the WHOLE scanned universe (not just the stocks that fired today): one stock's own
  // history is a tiny sample, the pooled number is what makes the hit rate worth reading. Computed once per strategy.
  const pooledEdges = new Map<string, NonNullable<HistoricalEdge["pooled"]> | null>();
  for (const r of results) {
    if (!r.historicalEdge) continue;
    if (!pooledEdges.has(r.strategyUsed)) {
      const key = (Object.keys(AI_STRATEGY_LABELS) as AIStrategyKey[]).find((k) => AI_STRATEGY_LABELS[k].label === r.strategyUsed);
      if (!key) {
        pooledEdges.set(r.strategyUsed, null);
        continue;
      }
      if (signal?.aborted) throw new DOMException("Scan aborted", "AbortError");
      await new Promise((resolve) => setTimeout(resolve, 0));
      const e = computeHistoricalEdge(universe, aiStrategySignalGenerator(key, granularity));
      pooledEdges.set(r.strategyUsed, e.occurrences > 0 ? { occurrences: e.occurrences, hitRate: e.hitRate, avgReturnPct: e.avgReturnPct, stocks: universe.length } : null);
    }
    const p = pooledEdges.get(r.strategyUsed);
    if (p) r.historicalEdge = { ...r.historicalEdge, pooled: p };
  }

  results.sort((a, b) => b.confidence - a.confidence);
  return { results, providers, scannedAt };
}

// --- single-stock deep analysis ---------------------------------------------------------

const ALL_INDICATOR_KEYS = Object.keys(INDICATOR_LABELS) as IndicatorKey[];
const ALL_AI_STRATEGY_KEYS = Object.keys(AI_STRATEGY_LABELS) as AIStrategyKey[];

/**
 * Runs every indicator and every AI strategy against one stock, all at
 * once -- so if two strategies disagree (e.g. Trend Rider says BUY while
 * Trend Inverter flags exhaustion on the same stock), that disagreement is
 * shown explicitly with an explanation, instead of surfacing as two
 * separate, seemingly unrelated rows in the scan results table.
 */
export function analyzeStock(stock: Stock): StockAnalysis {
  const regime = marketRegime(stock);
  const indicators = ALL_INDICATOR_KEYS.map((key) => {
    const { vote, note } = evaluateIndicator(stock, key);
    return { key, label: INDICATOR_LABELS[key], vote, note };
  });

  const aiStrategies = ALL_AI_STRATEGY_KEYS.map((key) => {
    const out = evaluateAIStrategy(stock, key);
    const edge = out.applicable ? computeHistoricalEdge([stock], aiStrategySignalGenerator(key, stock.granularity)) : undefined;
    return {
      key,
      label: AI_STRATEGY_LABELS[key].label,
      applicable: out.applicable,
      signal: out.signal,
      confidence: Math.round(out.confidence),
      reason: out.reason,
      entryTiming: out.entryTiming,
      exitTiming: out.exitTiming,
      timeframe: out.timeframe,
      historicalEdge: edge,
      trend: out.trend,
      breakout: out.breakout ? withBreakoutExtras(stock, out.breakout) : undefined,
    };
  });

  const bullishCount = indicators.filter((i) => i.vote > 0).length;
  const bearishCount = indicators.filter((i) => i.vote < 0).length;
  const neutralCount = indicators.length - bullishCount - bearishCount;

  const activeStrategies = aiStrategies.filter((s) => s.applicable && s.signal !== "WATCH");
  const buyStrategies = activeStrategies.filter((s) => s.signal === "BUY");
  const sellStrategies = activeStrategies.filter((s) => s.signal === "SELL");

  let conflictNote: string | undefined;
  if (buyStrategies.length > 0 && sellStrategies.length > 0) {
    conflictNote = `${buyStrategies.map((s) => s.label).join(" & ")} ${buyStrategies.length > 1 ? "see" : "sees"} a BUY case, while ${sellStrategies
      .map((s) => s.label)
      .join(" & ")} ${sellStrategies.length > 1 ? "see" : "sees"} a SELL case on the same stock right now. That's not a bug -- trend-following and contrarian strategies use opposite logic by design, and a strong existing trend that's also looking stretched (high RSI, decelerating momentum) is exactly the situation where they disagree. Read both reasons below before deciding which view fits what you're trying to do.`;
  }

  // The old version compared bullishCount - bearishCount against a fixed
  // threshold (e.g. net >= 5 -> "strong_bullish"), which ignored how many
  // indicators were actually neutral. That let something like 7 bullish / 2
  // bearish / 9 neutral (a slim plurality, well under half the indicators)
  // get called "Strongly Bullish" just because the gap between bullish and
  // bearish happened to be 5. Dividing by the total indicator count instead
  // means a high neutral count correctly dilutes the result toward "mixed".
  const totalIndicators = bullishCount + bearishCount + neutralCount;
  const netScore = totalIndicators > 0 ? (bullishCount - bearishCount) / totalIndicators : 0;

  let lean: StockAnalysis["summary"]["lean"] = "mixed";
  if (netScore >= 0.5) lean = "strong_bullish";
  else if (netScore >= 0.2) lean = "bullish";
  else if (netScore <= -0.5) lean = "strong_bearish";
  else if (netScore <= -0.2) lean = "bearish";

  return {
    stock,
    regime,
    indicators,
    aiStrategies,
    summary: { bullishCount, bearishCount, neutralCount, lean, conflictNote },
  };
}
