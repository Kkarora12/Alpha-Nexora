"use client";

import { useEffect, useMemo } from "react";
import clsx from "clsx";
import { Stock, StockAnalysis } from "@/types";
import { analyzeStock } from "@/lib/marketApi";
import { confidenceClass } from "@/lib/confidence";
import TradeButton from "./trading/TradeButton";
import ChartButton from "./charts/ChartButton";
import BreakoutBadge from "./breakout/BreakoutBadge";
import BreakoutDetails from "./breakout/BreakoutDetails";
import TrendDetails from "./trend/TrendDetails";
import { useEscapeClose } from "@/lib/ui/useEscapeClose";
import PriceChart from "./PriceChart";
import GlassCard from "./GlassCard";
import SignalBadge from "./SignalBadge";
import { X, TrendingUp, TrendingDown, Minus, AlertTriangle } from "lucide-react";

const LEAN_COPY: Record<StockAnalysis["summary"]["lean"], { label: string; className: string }> = {
  strong_bullish: { label: "Strongly Bullish", className: "text-buy" },
  bullish: { label: "Bullish", className: "text-buy" },
  mixed: { label: "Mixed / No Clear Lean", className: "text-watch" },
  bearish: { label: "Bearish", className: "text-sell" },
  strong_bearish: { label: "Strongly Bearish", className: "text-sell" },
};

function VoteIcon({ vote }: { vote: number }) {
  if (vote > 0) return <TrendingUp size={13} className="text-buy" />;
  if (vote < 0) return <TrendingDown size={13} className="text-sell" />;
  return <Minus size={13} className="text-dim" />;
}

export default function StockAnalysisDrawer({
  stock,
  onClose,
  onTrade,
  onChart,
}: {
  stock: Stock | null;
  onClose: () => void;
  onTrade?: (stock: Stock) => void;
  onChart?: (stock: Stock) => void;
}) {
  const analysis: StockAnalysis | null = useMemo(() => (stock ? analyzeStock(stock) : null), [stock]);

  // Escape closes the drawer (only when it is the topmost overlay).
  useEscapeClose(onClose, Boolean(stock));

  // The page behind it doesn't scroll while it's open.
  useEffect(() => {
    if (!stock) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [stock]);

  if (!stock || !analysis) return null;

  const lean = LEAN_COPY[analysis.summary.lean];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Full analysis: ${stock.name}`}
        className="h-full w-full max-w-2xl overflow-y-auto bg-void p-6 shadow-glass lg:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-xl font-semibold text-ink">{stock.name}</h2>
              <span
                className={clsx(
                  "rounded-sm px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider",
                  stock.dataSource === "live" ? "bg-buy/10 text-buy" : "bg-dim/10 text-dim"
                )}
              >
                {stock.dataSource === "live" ? "Live" : "Sim"}
              </span>
              {stock.isIndex && (
                <span className="rounded-sm bg-deepblue/40 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-ink/70">
                  Index
                </span>
              )}
            </div>
            {analysis?.regime && (
              <div className={clsx(
                "mt-2 inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 font-mono text-[11px] font-medium",
                analysis.regime === "UPTREND"   ? "border-buy/40 bg-buy/10 text-buy" :
                analysis.regime === "DOWNTREND" ? "border-sell/40 bg-sell/10 text-sell" :
                                                 "border-watch/40 bg-watch/10 text-watch"
              )}>
                <span className={clsx("h-1.5 w-1.5 rounded-full",
                  analysis.regime === "UPTREND" ? "bg-buy" :
                  analysis.regime === "DOWNTREND" ? "bg-sell" : "bg-watch")} />
                {analysis.regime === "UPTREND" ? "UPTREND — only BUY signals pass" :
                 analysis.regime === "DOWNTREND" ? "DOWNTREND — only SELL signals pass" :
                 "SIDEWAYS — both directions evaluated"}
              </div>
            )}
            <p className="mt-1 font-mono text-[12.5px] text-dim">
              {stock.symbol} ·{" "}
              <span className="text-ink">{stock.ltp.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>{" "}
              <span className={stock.changePct >= 0 ? "text-buy" : "text-sell"}>
                {stock.changePct >= 0 ? "+" : ""}{stock.changePct.toFixed(2)}%
              </span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onChart && <ChartButton symbol={stock.symbol} onClick={() => onChart(stock)} />}
            {onTrade && <TradeButton symbol={stock.symbol} disabled={stock.isIndex} onClick={() => onTrade(stock)} />}
            <button onClick={onClose} aria-label="Close analysis" className="rounded-sm p-1.5 text-dim hover:bg-panel2 hover:text-ink">
              <X size={18} />
            </button>
          </div>
        </div>

        {stock.candles.length > 0 && (
          <GlassCard className="mt-5 p-4">
            <PriceChart candles={stock.candles} granularity={stock.granularity} />
          </GlassCard>
        )}

        {/* Summary */}
        <GlassCard className="mt-5 p-5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] uppercase tracking-widest text-dim">Indicator Consensus</span>
            <span className={clsx("font-display text-[15px] font-semibold", lean.className)}>{lean.label}</span>
          </div>
          <div className="mt-3 flex gap-4 font-mono text-[12px]">
            <span className="text-buy">{analysis.summary.bullishCount} bullish</span>
            <span className="text-sell">{analysis.summary.bearishCount} bearish</span>
            <span className="text-dim">{analysis.summary.neutralCount} neutral</span>
          </div>

          {analysis.summary.conflictNote && (
            <div className="mt-4 flex gap-2.5 rounded-sm border border-watch/30 bg-watch/5 p-3.5">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-watch" />
              <p className="text-[12.5px] leading-relaxed text-ink">{analysis.summary.conflictNote}</p>
            </div>
          )}
        </GlassCard>

        {/* AI Strategies */}
        <div className="mt-6">
          <h3 className="font-mono text-[11px] uppercase tracking-widest text-dim">Smart AI Trading Strategies</h3>
          <div className="mt-3 space-y-3">
            {analysis.aiStrategies.map((s) => (
              <GlassCard key={s.key} className="p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[13.5px] font-medium text-ink">{s.label}</p>
                  {s.applicable ? (
                    <span className="flex items-center gap-2">
                      {s.breakout && <BreakoutBadge status={s.breakout.status} direction={s.breakout.direction} compact />}
                      <SignalBadge signal={s.signal} />
                    </span>
                  ) : (
                    <span className="rounded-sm border border-line/40 px-2 py-0.5 font-mono text-[11px] text-dim">N/A for this segment</span>
                  )}
                </div>
                {s.applicable && (
                  <>
                    <p className="mt-2 text-[12.5px] leading-relaxed text-dim">{s.reason}</p>
                    {s.breakout && (
                      <div className="mt-3 rounded-sm border border-line/15 bg-panel2/40 p-3">
                        <BreakoutDetails b={s.breakout} ltp={stock.ltp} />
                      </div>
                    )}
                    {s.trend && (
                      <div className="mt-3 rounded-sm border border-line/15 bg-panel2/40 p-3">
                        <TrendDetails t={s.trend} ltp={stock.ltp} />
                      </div>
                    )}
                    <div className="mt-2.5 flex flex-wrap items-center gap-3 font-mono text-[11px] text-dim">
                      <span>
                        Confidence: <span className={confidenceClass(s.confidence)}>{s.confidence}%</span>
                      </span>
                      {s.historicalEdge && s.historicalEdge.occurrences > 0 && (
                        <span>
                          Hist. edge:{" "}
                          <span className={confidenceClass(s.historicalEdge.hitRate)}>{s.historicalEdge.hitRate}%</span>{" "}
                          (n={s.historicalEdge.occurrences}, this stock only)
                        </span>
                      )}
                      <span>{s.timeframe}</span>
                    </div>
                    {(s.signal !== "WATCH" || s.breakout) && (
                      <p className="mt-2 text-[11.5px] text-dim">
                        <span className="text-ink">Entry:</span> {s.entryTiming} · <span className="text-ink">Exit:</span> {s.exitTiming}
                      </p>
                    )}
                  </>
                )}
              </GlassCard>
            ))}
          </div>
        </div>

        {/* Indicators */}
        <div className="mt-6">
          <h3 className="font-mono text-[11px] uppercase tracking-widest text-dim">Technical Indicators</h3>
          <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {analysis.indicators.map((i) => (
              <div key={i.key} className="flex items-start gap-2 rounded-sm border border-line/15 px-3 py-2">
                <span className="mt-0.5"><VoteIcon vote={i.vote} /></span>
                <div>
                  <p className="text-[12.5px] text-ink">{i.label}</p>
                  <p className="text-[11px] text-dim">{i.note}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <p className="mt-7 text-[11px] leading-relaxed text-dim">
          This is a snapshot of every indicator and strategy&apos;s current read on {stock.symbol} — not a single
          combined recommendation. Different methodologies can and do disagree; that&apos;s shown here on purpose
          rather than averaged away.
        </p>
      </div>
    </div>
  );
}
