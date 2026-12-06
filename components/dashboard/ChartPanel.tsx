"use client";

import { useMemo, useState } from "react";
import clsx from "clsx";
import { CandlestickChart, ChartLine as LineIcon, X } from "lucide-react";
import LiveChart, { ChartLine, ChartMarker, HoverBar, OverlayToggles } from "@/components/charts/LiveChart";
import BreakoutBadge from "@/components/breakout/BreakoutBadge";
import { CHART_INTERVALS, CHART_INTERVAL_ORDER, ChartInterval } from "@/lib/chart/intervals";
import { hasVolume } from "@/lib/chart/overlays";
import { useChartData } from "@/lib/chart/useChartData";
import { analyzeBreakout } from "@/lib/breakout/analyze";
import { indicatorSnapshot, IndicatorSnapshot } from "@/lib/dashboard/indicators";
import { buildTradePlan, ScanPlanInput } from "@/lib/dashboard/tradePlan";
import type { PanelConfig } from "@/lib/dashboard/store";
import { usePaper } from "@/lib/paper/usePaper";
import type { Side } from "@/lib/paper/types";
import type { ScanResult } from "@/types";
import { entryTimingForResult, exitTimingForResult } from "@/lib/presentation/signalTiming";
import type { TradeSuggestion, TradeTarget } from "@/components/trading/OrderTicket";

const CANDLES_PER_DAY: Record<ChartInterval, number> = { "5m": 75, "15m": 25, "1h": 6, "1D": 1 };

const inr = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = (n: number) => (n >= 1e7 ? `${(n / 1e7).toFixed(2)}Cr` : n >= 1e5 ? `${(n / 1e5).toFixed(2)}L` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(Math.round(n)));
const arrow = (t: 1 | -1 | 0) => (t > 0 ? "▲" : t < 0 ? "▼" : "•");

function barTime(unixSeconds: number, intraday: boolean) {
  return new Date(unixSeconds * 1000).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata", day: "2-digit", month: "short",
    ...(intraday ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  });
}

const pill = "rounded-sm border px-2 py-0.5 font-mono text-[10.5px] transition";
const pillOn = "border-buy/60 bg-buy/10 text-ink";
const pillOff = "border-line/30 text-dim hover:text-ink";

function Chip({ label, value, tone, title }: { label: string; value: string; tone?: "buy" | "sell" | "watch" | "ink"; title?: string }) {
  return (
    <span title={title} className="inline-flex items-baseline gap-1 rounded-sm bg-panel2/70 px-1.5 py-0.5 font-mono text-[10.5px]">
      <span className="text-dim">{label}</span>
      <span className={clsx("tnum", tone === "buy" ? "text-buy" : tone === "sell" ? "text-sell" : tone === "watch" ? "text-watch" : "text-ink")}>{value}</span>
    </span>
  );
}

function IndicatorStrip({ s, intraday, price }: { s: IndicatorSnapshot; intraday: boolean; price: number | undefined }) {
  const rsiTone = s.rsi === null ? "ink" : s.rsi >= 70 ? "sell" : s.rsi <= 30 ? "buy" : "ink";
  return (
    <div className="flex flex-wrap gap-1">
      {s.rsi !== null && <Chip label="RSI" value={`${s.rsi.toFixed(0)} ${arrow(s.rsiTrend)}`} tone={rsiTone} title={s.rsi >= 70 ? "Overbought" : s.rsi <= 30 ? "Oversold" : "RSI (14)"} />}
      {s.macdHist !== null && <Chip label="MACD" value={`${s.macdHist >= 0 ? "+" : ""}${s.macdHist.toFixed(2)} ${arrow(s.macdTrend)}`} tone={s.macdHist >= 0 ? "buy" : "sell"} title="MACD histogram and whether it is rising" />}
      {s.adx !== null && <Chip label="ADX" value={s.adx.toFixed(0)} tone={s.adx >= 25 ? "watch" : "ink"} title={s.adx >= 25 ? "Strong trend" : "Weak trend"} />}
      <Chip label="Trend" value={s.trend === "UP" ? "▲ Up" : s.trend === "DOWN" ? "▼ Down" : "↔ Side"} tone={s.trend === "UP" ? "buy" : s.trend === "DOWN" ? "sell" : "ink"} title="Price vs EMA 20 / EMA 50" />
      {s.volumeRatio !== null && <Chip label="Vol" value={`${s.volumeRatio.toFixed(1)}×`} tone={s.volumeRatio >= 1.5 ? "watch" : "ink"} title="Latest candle's volume vs the average of the previous 20" />}
      {s.atrPct !== null && <Chip label="ATR" value={`${s.atrPct.toFixed(2)}%`} title="Average true range as % of price" />}
      {s.support !== null && s.resistance !== null && <Chip label="S/R" value={`${inr(s.support)} / ${inr(s.resistance)}`} title="Recent support / resistance" />}
      {intraday && s.vwap !== null && price !== undefined && <Chip label="VWAP" value={price >= s.vwap ? "above" : "below"} tone={price >= s.vwap ? "buy" : "sell"} title={`Session VWAP ${inr(s.vwap)}`} />}
    </div>
  );
}

export default function ChartPanel({
  config, scanResult, onUpdate, onRemove, onTrade,
}: {
  config: PanelConfig;
  scanResult?: ScanResult;
  onUpdate: (patch: Partial<Omit<PanelConfig, "id" | "symbol" | "name">>) => void;
  onRemove: () => void;
  onTrade: (target: TradeTarget, side: Side, suggestion?: TradeSuggestion) => void;
}) {
  const { symbol, interval, type, overlays, showPlan } = config;
  const cfg = CHART_INTERVALS[interval];
  const d = CANDLES_PER_DAY[interval];
  const [hover, setHover] = useState<HoverBar>(null);

  const { data, error, loading } = useChartData(symbol, interval);
  const { marks, state } = usePaper();
  const candles = useMemo(() => data?.candles ?? [], [data]);

  // live price: the shared quote feed when it is fresher than the chart data, otherwise the chart's own
  const mark = marks[symbol];
  const fresher = data && mark && (mark.at ?? 0) >= Date.parse(data.asOf);
  const price = fresher ? mark.ltp : data?.ltp;
  const dayChange = fresher ? mark.changePct : data?.changePct;
  const volumeAvailable = hasVolume(candles);
  const isIndex = Boolean(data?.isIndex);

  const breakout = useMemo(() => (candles.length ? analyzeBreakout(candles, { candlesPerDay: d }) : null), [candles, d]);
  const indicators = useMemo(() => (candles.length ? indicatorSnapshot(candles, price, d) : null), [candles, price, d]);

  const scanPlan: ScanPlanInput | null = useMemo(() => {
    if (!scanResult) return null;
    const side = scanResult.signal === "WATCH" ? scanResult.breakout?.plan.side : scanResult.signal;
    return side ? { side, entry: scanResult.entry, stopLoss: scanResult.stopLoss, target: scanResult.target, label: `Scan: ${scanResult.strategyUsed}` } : null;
  }, [scanResult]);
  const plan = useMemo(() => (price ? buildTradePlan({ candles, price, scan: scanPlan, breakout }) : null), [candles, price, scanPlan, breakout]);

  const lines: ChartLine[] = useMemo(() => {
    const out: ChartLine[] = [];
    if (showPlan && plan) {
      out.push({ id: "plan-entry", price: plan.entry, label: "Entry", tone: "ink" });
      out.push({ id: "plan-stop", price: plan.stopLoss, label: "Stop", tone: "sell" });
      out.push({ id: "plan-target", price: plan.target, label: "Target", tone: "buy" });
    }
    if (breakout && breakout.status !== "BREAKOUT_FAILED") out.push({ id: "level", price: breakout.level, label: breakout.direction > 0 ? "Resistance" : "Support", tone: "watch" });
    for (const p of state.positions) if (p.symbol === symbol && p.qty !== 0) out.push({ id: `pos-${p.product}`, price: p.avgPrice, label: `${p.qty > 0 ? "Long" : "Short"} ${Math.abs(p.qty)}`, tone: "ink" });
    return out.slice(0, 9);
  }, [showPlan, plan, breakout, state.positions, symbol]);

  const markers: ChartMarker[] = useMemo(
    () => state.trades.filter((t) => t.symbol === symbol).slice(-30).map((t) => ({ time: Math.floor(t.time / 1000), side: t.side, text: `${t.side === "BUY" ? "B" : "S"} ${t.qty}` })),
    [state.trades, symbol]
  );

  const last = candles[candles.length - 1];
  const bar: HoverBar = hover ?? (last ? { time: last.time, open: last.open, high: Math.max(last.high, price ?? last.high), low: Math.min(last.low, price ?? last.low), close: price ?? last.close, volume: last.volume } : null);

  const toggleOverlay = (k: keyof OverlayToggles) => onUpdate({ overlays: { ...overlays, [k]: !overlays[k] } });
  const target = (): TradeTarget => ({ symbol, name: config.name, ltp: price ?? 0, changePct: dayChange });
  const suggestion = (side: Side): TradeSuggestion | undefined =>
    plan && plan.side === side ? { signal: side, entry: plan.entry, stopLoss: plan.stopLoss, target: plan.target, strategy: plan.sourceLabel } : undefined;

  return (
    <section aria-label={`${symbol} chart`} className="flex h-full min-h-[420px] min-w-0 flex-col overflow-hidden rounded-sm border border-line/20 bg-panel lg:min-h-0">
      {/* header */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line/15 px-2.5 py-1.5">
        <div className="flex items-baseline gap-1.5">
          <span className="font-display text-[15px] text-ink">{symbol}</span>
          <span className="max-w-[140px] truncate text-[11px] text-dim">{config.name}</span>
        </div>
        {price !== undefined && (
          <span className="font-mono text-[14px] tnum text-ink">
            ₹{inr(price)}
            {dayChange !== undefined && <span className={clsx("ml-1.5 text-[11.5px]", dayChange >= 0 ? "text-buy" : "text-sell")}>{dayChange >= 0 ? "+" : ""}{dayChange.toFixed(2)}%</span>}
          </span>
        )}
        {data && (
          <span title={data.provider} className={clsx("inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-wider", data.dataSource === "live" ? "bg-buy/15 text-buy" : "bg-watch/15 text-watch")}>
            <span className={clsx("h-1.5 w-1.5 rounded-full", data.dataSource === "live" ? "animate-pulse bg-buy" : "bg-watch")} />
            {data.dataSource === "live" ? "Live" : "Sim"}
          </span>
        )}
        {breakout && <BreakoutBadge status={breakout.status} direction={breakout.direction} compact />}
        <button onClick={onRemove} aria-label={`Close ${symbol} chart`} className="ml-auto rounded-sm p-1 text-dim hover:bg-panel2 hover:text-ink"><X size={14} /></button>
      </div>

      {/* controls */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line/10 px-2.5 py-1">
        <div role="group" aria-label="Interval" className="flex gap-1">
          {CHART_INTERVAL_ORDER.map((iv) => (
            <button key={iv} aria-pressed={interval === iv} onClick={() => { onUpdate({ interval: iv }); setHover(null); }} className={clsx(pill, interval === iv ? pillOn : pillOff)}>{CHART_INTERVALS[iv].label}</button>
          ))}
        </div>
        <div role="group" aria-label="Chart type" className="flex gap-1">
          <button aria-pressed={type === "candles"} aria-label="Candlestick chart" title="Candlesticks" onClick={() => onUpdate({ type: "candles" })} className={clsx(pill, "px-1.5", type === "candles" ? pillOn : pillOff)}><CandlestickChart size={12} /></button>
          <button aria-pressed={type === "line"} aria-label="Line chart" title="Line" onClick={() => onUpdate({ type: "line" })} className={clsx(pill, "px-1.5", type === "line" ? pillOn : pillOff)}><LineIcon size={12} /></button>
        </div>
        <div role="group" aria-label="Indicators" className="flex flex-wrap gap-1">
          {([["ema20", "EMA20", true], ["ema50", "EMA50", true], ["vwap", "VWAP", cfg.intraday && volumeAvailable], ["bollinger", "BB", true], ["volume", "Vol", volumeAvailable]] as [keyof OverlayToggles, string, boolean][]).map(([k, label, ok]) => (
            <button key={k} disabled={!ok} aria-pressed={overlays[k] && ok} onClick={() => toggleOverlay(k)} className={clsx(pill, overlays[k] && ok ? pillOn : pillOff, !ok && "cursor-not-allowed opacity-40")}>{label}</button>
          ))}
          <button aria-pressed={showPlan} title="Show Entry / Stop / Target on the chart" onClick={() => onUpdate({ showPlan: !showPlan })} className={clsx(pill, showPlan ? pillOn : pillOff)}>Plan</button>
        </div>
        {!isIndex && (
          <div className="ml-auto flex gap-1">
            <button disabled={price === undefined} onClick={() => onTrade(target(), "BUY", suggestion("BUY"))} className="rounded-sm bg-buy px-2.5 py-0.5 font-mono text-[10.5px] uppercase tracking-wider text-void hover:opacity-90 disabled:opacity-40">Buy</button>
            <button disabled={price === undefined} onClick={() => onTrade(target(), "SELL", suggestion("SELL"))} className="rounded-sm bg-sell px-2.5 py-0.5 font-mono text-[10.5px] uppercase tracking-wider text-white hover:opacity-90 disabled:opacity-40">Sell</button>
          </div>
        )}
      </div>

      {/* chart */}
      <div className="relative min-h-[180px] flex-1">
        {bar && (
          <div className="pointer-events-none absolute left-2 top-1 z-10 flex flex-wrap gap-x-2.5 font-mono text-[10px] text-dim tnum">
            <span>{barTime(bar.time, cfg.intraday)}</span>{" "}
            <span>O <b className="font-normal text-ink">{inr(bar.open)}</b></span>{" "}
            <span>H <b className="font-normal text-ink">{inr(bar.high)}</b></span>{" "}
            <span>L <b className="font-normal text-ink">{inr(bar.low)}</b></span>{" "}
            <span>C <b className={clsx("font-normal", bar.close >= bar.open ? "text-buy" : "text-sell")}>{inr(bar.close)}</b></span>{" "}
            {volumeAvailable && <span>V <b className="font-normal text-ink">{compact(bar.volume)}</b></span>}
          </div>
        )}
        <LiveChart candles={candles} resetKey={`${symbol}|${interval}`} livePrice={price} type={type} overlays={overlays} lines={lines} markers={markers} intraday={cfg.intraday} onHover={setHover} />
        {loading && <div className="absolute inset-0 flex items-center justify-center text-[12px] text-dim">Loading chart…</div>}
        {!loading && candles.length === 0 && <div className="absolute inset-0 flex items-center justify-center text-[12px] text-dim">No chart data available.</div>}
      </div>

      {/* trade plan + indicators: everything on one screen */}
      <div className="space-y-1.5 border-t border-line/15 px-2.5 py-1.5">
        {plan ? (
          <div className="flex flex-wrap items-center gap-1">
            <span className={clsx("rounded-sm px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase", plan.side === "BUY" ? "bg-buy/15 text-buy" : "bg-sell/15 text-sell")}>{plan.side}</span>
            <Chip label="Entry" value={inr(plan.entry)} />
            <Chip label="Stop" value={`${inr(plan.stopLoss)} (−${plan.riskPct.toFixed(1)}%)`} tone="sell" />
            <Chip label="Target" value={`${inr(plan.target)} (+${plan.rewardPct.toFixed(1)}%)`} tone="buy" />
            <Chip label="R:R" value={`1 : ${plan.riskReward.toFixed(1)}`} />
            <span className="text-[10px] text-dim">{plan.sourceLabel}</span>
          </div>
        ) : (
          <div className="text-[10.5px] text-dim">No clear trade plan: the trend is sideways and there is no breakout setup.</div>
        )}
        {indicators && <IndicatorStrip s={indicators} intraday={cfg.intraday} price={price} />}
        {breakout && <p className="line-clamp-2 text-[10.5px] leading-snug text-dim" title={breakout.summary}>{breakout.summary}</p>}

        {/* Read-only timing context: display only the timing and levels already produced by the existing scanner. */}
        <div className="grid gap-2 border-t border-line/10 pt-2 sm:grid-cols-2 xl:grid-cols-4">
          <div className="min-w-0 rounded-sm border border-line/15 bg-panel2/45 px-2 py-1.5">
            <div className="text-[9px] font-semibold uppercase tracking-[0.14em] text-dim">Latest candle</div>
            <div className="mt-1 font-mono text-[11px] text-ink">{last ? barTime(last.time, cfg.intraday) : "Waiting for candles"}</div>
            <div className="mt-0.5 text-[9.5px] text-dim">
              {data ? `Data refreshed ${new Date(data.asOf).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false })} IST` : "No data timestamp"}
            </div>
          </div>
          <div className="min-w-0 rounded-sm border border-buy/20 bg-buy/5 px-2 py-1.5">
            <div className="text-[9px] font-semibold uppercase tracking-[0.14em] text-buy">Entry timing context</div>
            <div className="mt-1 text-[10.5px] leading-snug text-ink">{scanResult ? entryTimingForResult(scanResult) : (plan ? `Existing plan entry reference: ₹${inr(plan.entry)}.` : "No scan timing context. Wait for a valid setup in the scanner.")}</div>
          </div>
          <div className="min-w-0 rounded-sm border border-sell/20 bg-sell/5 px-2 py-1.5">
            <div className="text-[9px] font-semibold uppercase tracking-[0.14em] text-sell">Exit timing context</div>
            <div className="mt-1 text-[10.5px] leading-snug text-ink">{scanResult ? exitTimingForResult(scanResult) : (plan ? `Existing plan references stop ₹${inr(plan.stopLoss)} and target ₹${inr(plan.target)}.` : "No exit timing context is available without a valid plan.")}</div>
          </div>
          <div className="min-w-0 rounded-sm border border-line/15 bg-panel2/45 px-2 py-1.5">
            <div className="text-[9px] font-semibold uppercase tracking-[0.14em] text-dim">Review checkpoints</div>
            <div className="mt-1 font-mono text-[11px] text-ink">After next {interval} candle closes</div>
            <div className="mt-0.5 text-[9.5px] leading-snug text-dim">{plan ? `Entry ₹${inr(plan.entry)} · Stop ₹${inr(plan.stopLoss)} · Target ₹${inr(plan.target)}` : "No calculated entry, stop or target is available yet."}</div>
          </div>
        </div>
        <p className="text-[9px] leading-snug text-dim">Timing text and price levels come from the app’s existing calculations; they are not guaranteed future timestamps or instructions. Verify whether the feed is Live or Sim before relying on any displayed value.</p>
        {error && <p className="text-[10.5px] text-watch">{error}</p>}
      </div>
    </section>
  );
}
