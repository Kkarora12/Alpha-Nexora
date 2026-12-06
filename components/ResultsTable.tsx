"use client";

import { Fragment, useMemo, useState } from "react";
import clsx from "clsx";
import { ScanResult, Stock } from "@/types";
import TradeButton from "./trading/TradeButton";
import ChartButton from "./charts/ChartButton";
import SignalBadge from "./SignalBadge";
import BreakoutBadge from "./breakout/BreakoutBadge";
import BreakoutDetails from "./breakout/BreakoutDetails";
import TrendDetails from "./trend/TrendDetails";
import { BREAKOUT_LABELS, BreakoutStatus } from "@/lib/breakout/analyze";
import { confidenceClass, confidenceBarClass } from "@/lib/confidence";
import { candlesToDurationLabel } from "@/lib/granularity";
import { entryTimingForResult, exitTimingForResult } from "@/lib/presentation/signalTiming";
import { ArrowUp, ArrowDown, ArrowUpDown, ChevronLeft, ChevronRight, ScanSearch } from "lucide-react";

type ColumnKey =
  | "name" | "symbol" | "price" | "signal" | "entry" | "stopLoss" | "target"
  | "confidence" | "edge" | "timing" | "strategy" | "entryTiming" | "exitTiming" | "riskReward" | "timeframe" | "time";

const COLUMNS: { key: ColumnKey; label: string; align?: "right" }[] = [
  { key: "name", label: "Stock" },
  { key: "price", label: "LTP", align: "right" },
  { key: "signal", label: "Signal" },
  { key: "timing", label: "Est. window" },
  { key: "entry", label: "Entry", align: "right" },
  { key: "stopLoss", label: "Stop", align: "right" },
  { key: "target", label: "Target", align: "right" },
  { key: "confidence", label: "Confidence" },
  { key: "edge", label: "Historical Edge" },
  { key: "timeframe", label: "Timeframe" },
  { key: "riskReward", label: "Risk / Reward" },
];


function breakoutTimingWindow(result: ScanResult): { headline: string; detail: string } | null {
  const timing = result.breakout?.timing;
  if (!timing) return null;
  const dateTime = (unix: number) => new Date(unix * 1000).toLocaleString("en-IN", {
    weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
    hour12: false, timeZone: "Asia/Kolkata",
  });
  if (timing.kind === "expected") {
    return {
      headline: dateTime(timing.likely) + " IST",
      detail: timing.earliest && timing.latest
        ? `Window: ${dateTime(timing.earliest)}–${dateTime(timing.latest)} IST`
        : "Estimated window",
    };
  }
  if (timing.kind === "hold-test") {
    return { headline: "Awaiting hold", detail: `Check by ${dateTime(timing.likely)} IST` };
  }
  return {
    headline: timing.kind === "confirmed" ? "Confirmed" : "Failed",
    detail: dateTime(timing.likely) + " IST",
  };
}

const PAGE_SIZE = 8;

function sortValue(r: ScanResult, key: ColumnKey): string | number {
  switch (key) {
    case "name": return r.stock.name;
    case "symbol": return r.stock.symbol;
    case "price": return r.stock.ltp;
    case "signal": return r.signal;
    case "entry": return r.entry;
    case "stopLoss": return r.stopLoss;
    case "target": return r.target;
    case "confidence": return r.confidence;
    case "edge": return r.historicalEdge?.hitRate ?? -1;
    case "timing": return r.breakout?.timing?.likely ?? -1;
    case "strategy": return r.strategyUsed;
    case "entryTiming": return r.entryTiming;
    case "exitTiming": return r.exitTiming;
    case "riskReward": return r.riskReward;
    case "timeframe": return r.timeframe;
    case "time": return r.time;
  }
}

export default function ResultsTable({
  results,
  onAnalyze,
  onTrade,
  onChart,
}: {
  results: ScanResult[];
  onAnalyze?: (stock: Stock) => void;
  onTrade?: (result: ScanResult) => void;
  onChart?: (stock: Stock) => void;
}) {
  const hasActions = Boolean(onTrade || onChart);
  const [sortKey, setSortKey] = useState<ColumnKey>("confidence");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [boFilter, setBoFilter] = useState<BreakoutStatus | "ALL">("ALL");
  const [page, setPage] = useState(0);

  const boCounts = useMemo(() => {
    const c: Record<BreakoutStatus, number> = { PRE_BREAKOUT: 0, BREAKOUT_CONFIRMED: 0, BREAKOUT_FAILED: 0 };
    for (const r of results) if (r.breakout) c[r.breakout.status]++;
    return c;
  }, [results]);
  const hasBreakouts = boCounts.PRE_BREAKOUT + boCounts.BREAKOUT_CONFIRMED + boCounts.BREAKOUT_FAILED > 0;
  const activeFilter: BreakoutStatus | "ALL" = hasBreakouts && boFilter !== "ALL" && boCounts[boFilter] > 0 ? boFilter : "ALL";

  function toggleExpanded(rowId: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  }

  const sorted = useMemo(() => {
    const copy = results.filter((r) => activeFilter === "ALL" || r.breakout?.status === activeFilter);
    copy.sort((a, b) => {
      const av = sortValue(a, sortKey);
      const bv = sortValue(b, sortKey);
      const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [results, sortKey, sortDir, activeFilter]);

  const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageResults = sorted.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  function handleSort(key: ColumnKey) {
    setPage(0);
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  }

  if (results.length === 0) {
    return (
      <div className="rounded-sm border border-dashed border-line/30 p-12 text-center">
        <p className="text-sm text-dim">No matches for the current filters. Try a different combination, or run a new scan.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {hasBreakouts && (
        <div role="group" aria-label="Breakout category" className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[10.5px] uppercase tracking-widest text-dim">Breakout alerts</span>
          {([["ALL", "All", results.length], ["PRE_BREAKOUT", BREAKOUT_LABELS.PRE_BREAKOUT, boCounts.PRE_BREAKOUT], ["BREAKOUT_CONFIRMED", BREAKOUT_LABELS.BREAKOUT_CONFIRMED, boCounts.BREAKOUT_CONFIRMED], ["BREAKOUT_FAILED", BREAKOUT_LABELS.BREAKOUT_FAILED, boCounts.BREAKOUT_FAILED]] as [BreakoutStatus | "ALL", string, number][]).map(([key, label, n]) => (
            <button
              key={key}
              disabled={n === 0}
              aria-pressed={activeFilter === key}
              onClick={() => { setBoFilter(key); setPage(0); }}
              className={clsx(
                "rounded-sm border px-2.5 py-1 font-mono text-[11px] transition disabled:cursor-not-allowed disabled:opacity-40",
                activeFilter === key ? "border-buy/60 bg-buy/10 text-ink" : "border-line/30 text-dim hover:text-ink"
              )}
            >
              {label} <span className="opacity-70">{n}</span>
            </button>
          ))}
        </div>
      )}
    <div className="w-full min-w-0 overflow-x-auto rounded-sm border-y border-line/15 bg-panel/25">
      <table className="w-full min-w-[1240px] table-fixed text-left text-[10px] sm:text-[11px] lg:text-[12px]">
        <thead>
          <tr className="border-b border-line/15 bg-panel2 font-mono text-[10.5px] uppercase tracking-wider text-dim">
            <th className="w-7 px-1 py-2.5" />
            {COLUMNS.map((col) => (
              <th
                key={col.key}
                aria-sort={sortKey === col.key ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
                className={clsx(
                  "px-1.5 py-2.5 font-medium sm:px-2",
                  col.align === "right" && "text-right",
                  col.key === "name" && "w-[20%]",
                  col.key === "price" && "w-[8%]",
                  col.key === "signal" && "w-[10%]",
                  col.key === "timing" && "w-[13%]",
                  col.key === "entry" && "w-[7%]",
                  col.key === "stopLoss" && "w-[7%]",
                  col.key === "target" && "w-[7%]",
                  col.key === "confidence" && "w-[9%]",
                  col.key === "edge" && "w-[11%]",
                  col.key === "timeframe" && "w-[8%]",
                  col.key === "riskReward" && "w-[9%]"
                )}
              >
                <button onClick={() => handleSort(col.key)} className="inline-flex items-center gap-1 hover:text-ink">
                  {col.label}
                  {sortKey === col.key ? (
                    sortDir === "asc" ? <ArrowUp size={11} /> : <ArrowDown size={11} />
                  ) : (
                    <ArrowUpDown size={11} className="opacity-40" />
                  )}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pageResults.map((r) => {
            const rowId = `${r.stock.symbol}-${r.strategyUsed}`;
            const isOpen = expanded.has(rowId);
            return (
              <Fragment key={rowId}>
                <tr
                  onClick={() => toggleExpanded(rowId)}
                  className="cursor-pointer border-b border-line/15 transition-colors hover:bg-panel2/60"
                >
                  <td className="px-1 py-2.5 text-dim">
                    {/* keyboard access: Enter/Space "clicks" this button, and the click bubbles to the row's toggle */}
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={`${isOpen ? "Hide" : "Show"} details for ${r.stock.symbol}`}
                      className="flex items-center"
                    >
                      <ChevronRight size={13} className={clsx("transition-transform", isOpen && "rotate-90")} />
                    </button>
                  </td>
                  <td className="min-w-0 px-1.5 py-2.5 text-ink sm:px-2.5">
                    <div className="min-w-0">
                      <div className="truncate font-medium" title={r.stock.name}>{r.stock.name}</div>
                      <div className="mt-0.5 flex min-w-0 items-center gap-1.5 font-mono text-[9.5px] text-dim">
                        <span className="truncate">{r.stock.symbol}</span>
                        <span className={clsx("shrink-0 rounded-sm px-1 py-0.5 text-[8px] uppercase", r.stock.dataSource === "live" ? "bg-buy/10 text-buy" : "bg-dim/10 text-dim")}>{r.stock.dataSource === "live" ? "Live" : "Sim"}</span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        <span className={clsx("rounded-sm border px-1 py-0.5 font-mono text-[8px]", r.breakout ? "border-buy/30 bg-buy/10 text-buy" : "border-sell/20 text-sell")}>BB {r.breakout ? "YES" : "—"}</span>
                        <span className={clsx("rounded-sm border px-1 py-0.5 font-mono text-[8px]", r.trend ? "border-buy/30 bg-buy/10 text-buy" : "border-sell/20 text-sell")}>TR {r.trend ? "YES" : "—"}</span>
                        {hasActions && <span className="ml-1 inline-flex gap-1" onClick={(e) => e.stopPropagation()}>
                          {onChart && <ChartButton symbol={r.stock.symbol} compact onClick={() => onChart(r.stock)} />}
                          {onTrade && <TradeButton symbol={r.stock.symbol} compact disabled={r.stock.isIndex} onClick={() => onTrade(r)} />}
                        </span>}
                      </div>
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-1 py-2.5 text-right font-mono tnum text-ink sm:px-2 sm:py-2.5">{r.stock.ltp.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                  <td className="px-1.5 py-2.5 sm:px-2.5">
                    <div className="flex flex-col items-start gap-1">
                      <SignalBadge signal={r.signal} />
                      {r.breakout && <BreakoutBadge status={r.breakout.status} direction={r.breakout.direction} compact />}
                    </div>
                  </td>
                  <td className="px-1.5 py-2.5 sm:px-2">
                    {(() => {
                      const timing = breakoutTimingWindow(r);
                      return timing ? (
                        <div className="min-w-0" title={r.breakout?.timing?.summary}>
                          <span className="block truncate font-mono text-[10px] text-ink">{timing.headline}</span>
                          <span className="block truncate text-[9px] text-dim">{timing.detail}</span>
                        </div>
                      ) : <span className="text-dim">—</span>;
                    })()}
                  </td>
                  <td className="whitespace-nowrap px-1 py-2.5 text-right font-mono tnum text-dim sm:px-2 sm:py-2.5">{r.entry.toFixed(2)}</td>
                  <td className="whitespace-nowrap px-1 py-2.5 text-right font-mono tnum text-sell sm:px-2 sm:py-2.5">{r.stopLoss.toFixed(2)}</td>
                  <td className="whitespace-nowrap px-1 py-2.5 text-right font-mono tnum text-buy sm:px-2 sm:py-2.5">{r.target.toFixed(2)}</td>
                  <td className="px-1.5 py-2.5 sm:px-2">
                    <div className="flex items-center gap-1 sm:gap-2">
                      <div className="hidden h-1.5 w-10 overflow-hidden rounded-full bg-panel2 sm:block">
                        <div className={clsx("h-full", confidenceBarClass(r.confidence))} style={{ width: `${r.confidence}%` }} />
                      </div>
                      <span className={clsx("font-mono text-[11.5px] tnum font-medium", confidenceClass(r.confidence))}>{r.confidence}%</span>
                    </div>
                  </td>
                  <td className="px-1.5 py-2.5 sm:px-2">
                    {r.historicalEdge ? (
                      <div className="min-w-0">
                        <span className={clsx("font-mono font-medium tnum", confidenceClass(r.historicalEdge.occurrences > 0 ? r.historicalEdge.hitRate : r.historicalEdge.pooled?.hitRate ?? 0))}>
                          {r.historicalEdge.occurrences > 0
                            ? `${r.historicalEdge.hitRate}%`
                            : r.historicalEdge.pooled
                              ? `${r.historicalEdge.pooled.hitRate}% pooled`
                              : "—"}
                        </span>
                        <div className="text-[9px] text-dim">{r.historicalEdge.occurrences} samples</div>
                      </div>
                    ) : <span className="text-dim">—</span>}
                  </td>
                  <td className="px-1.5 py-2.5 font-mono text-[10px] text-dim sm:px-2">
                    <span className="block truncate" title={r.timeframe}>{r.timeframe || "—"}</span>
                  </td>
                  <td className="whitespace-nowrap px-1.5 py-2.5 text-right font-mono tnum text-ink sm:px-2">
                    {r.riskReward || "—"}
                  </td>

                </tr>
                {isOpen && (
                  <tr className="border-b border-line/15 bg-panel2/40">
                    <td colSpan={COLUMNS.length + 1} className="px-3 py-3.5 sm:px-5">
                      <div className="mb-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                        <div className="rounded-sm border border-line/20 bg-panel/60 p-2.5">
                          <div className="font-mono text-[9px] uppercase tracking-widest text-dim">Signal issued</div>
                          <p className="mt-1 text-[11px] text-ink">Today · {new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })} · {r.time} IST</p>
                          <p className="mt-1 text-[10px] leading-relaxed text-dim">This is when the scanner generated the signal, not a guaranteed execution time.</p>
                        </div>
                        <div className="rounded-sm border border-line/20 bg-panel/60 p-2.5">
                          <div className="font-mono text-[9px] uppercase tracking-widest text-dim">Next weekday session</div>
                          <p className="mt-1 text-[11px] text-ink">{(() => { const d = new Date(); d.setHours(12, 0, 0, 0); do { d.setDate(d.getDate() + 1); } while (d.getDay() === 0 || d.getDay() === 6); return d.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", timeZone: "Asia/Kolkata" }); })()}</p>
                          <p className="mt-1 text-[10px] leading-relaxed text-dim">Weekends skipped; NSE holidays are not checked here. Reconfirm the signal at market open.</p>
                        </div>
                        <div className="rounded-sm border border-buy/20 bg-buy/5 p-2.5">
                          <div className="font-mono text-[9px] uppercase tracking-widest text-buy">Entry timing context</div>
                          <p className="mt-1 text-[11px] leading-relaxed text-ink">{entryTimingForResult(r)}</p>
                        </div>
                        <div className="rounded-sm border border-sell/20 bg-sell/5 p-2.5">
                          <div className="font-mono text-[9px] uppercase tracking-widest text-sell">Exit timing context</div>
                          <p className="mt-1 text-[11px] leading-relaxed text-ink">{exitTimingForResult(r)}</p>
                        </div>
                        <div className="rounded-sm border border-line/20 bg-panel/60 p-2.5">
                          <div className="font-mono text-[9px] uppercase tracking-widest text-dim">Strategy / timeframe</div>
                          <p className="mt-1 text-[11px] text-ink">{r.strategyUsed} · {r.timeframe}</p>
                        </div>
                        <div className="rounded-sm border border-line/20 bg-panel/60 p-2.5">
                          <div className="font-mono text-[9px] uppercase tracking-widest text-dim">Risk / reward · scan time</div>
                          <p className="mt-1 text-[11px] text-ink">{r.riskReward} · {r.time}</p>
                        </div>
                      </div>
                      <p className="mb-1 font-mono text-[10.5px] uppercase tracking-widest text-dim">Why this signal was generated</p>
                      <p className="mt-1 text-[13px] leading-relaxed text-ink">{r.reason}</p>

                      {r.breakout && (
                        <div className="mt-3 rounded-sm border border-line/15 bg-panel/60 p-3">
                          <BreakoutDetails b={r.breakout} ltp={r.stock.ltp} horizonLabel={r.breakout.followThrough ? candlesToDurationLabel(r.stock.granularity, r.breakout.followThrough.horizonCandles) : undefined} />
                        </div>
                      )}

                      {r.trend && (
                        <div className="mt-3 rounded-sm border border-line/15 bg-panel/60 p-3">
                          <TrendDetails t={r.trend} ltp={r.stock.ltp} />
                        </div>
                      )}

                      {r.historicalEdge && (
                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-sm border border-line/15 bg-panel/50 px-3 py-2 text-[11px]">
                          <span className="text-dim">Historical edge</span>
                          <span className={clsx("font-mono font-semibold", confidenceClass(r.historicalEdge.occurrences > 0 ? r.historicalEdge.hitRate : r.historicalEdge.pooled?.hitRate ?? 0))}>{r.historicalEdge.occurrences > 0 ? `${r.historicalEdge.hitRate}%` : r.historicalEdge.pooled ? `${r.historicalEdge.pooled.hitRate}% pooled` : "No history"}</span>
                          <span className="text-dim">{r.historicalEdge.occurrences} stock-specific samples</span>
                        </div>
                      )}

                      {r.historicalEdge && (
                        <>
                          <p className="mt-3 font-mono text-[10.5px] uppercase tracking-widest text-dim">
                            Historical edge — not a prediction, a backtested base rate
                          </p>
                          {r.historicalEdge.occurrences > 0 ? (
                            <p className="mt-1 text-[13px] leading-relaxed text-ink">
                              This exact setup fired on <span className="font-mono">{r.stock.symbol}</span>&apos;s own
                              history{" "}
                              <span className="font-mono">{r.historicalEdge.occurrences}</span> time
                              {r.historicalEdge.occurrences > 1 ? "s" : ""} over the available data. The trade
                              closed in profit (target hit, or ahead at the end of the window){" "}
                              <span className={clsx("font-mono font-medium", confidenceClass(r.historicalEdge.hitRate))}>
                                {r.historicalEdge.hitRate}%
                              </span>{" "}
                              of the time, averaging{" "}
                              <span className={clsx("font-mono", r.historicalEdge.avgReturnPct >= 0 ? "text-buy" : "text-sell")}>
                                {r.historicalEdge.avgReturnPct >= 0 ? "+" : ""}{r.historicalEdge.avgReturnPct}%
                              </span>{" "}
                              per occurrence over the next {candlesToDurationLabel(r.stock.granularity, r.historicalEdge.horizonCandles)}.
                              {r.historicalEdge.occurrences < 15 && (
                                <span className="text-watch">
                                  {" "}With only {r.historicalEdge.occurrences} occurrence{r.historicalEdge.occurrences > 1 ? "s" : ""} on
                                  this one stock, treat this hit rate as a rough signal, not a statistically solid number.
                                </span>
                              )}
                              {r.historicalEdge.pooled && r.historicalEdge.pooled.occurrences > r.historicalEdge.occurrences && (
                                <>
                                  {" "}Pooled across the {r.historicalEdge.pooled.stocks} stocks in this scan, the same setup fired{" "}
                                  <span className="font-mono">{r.historicalEdge.pooled.occurrences}</span> times:{" "}
                                  <span className={clsx("font-mono font-medium", confidenceClass(r.historicalEdge.pooled.hitRate))}>{r.historicalEdge.pooled.hitRate}%</span>{" "}
                                  in profit, averaging{" "}
                                  <span className={clsx("font-mono", r.historicalEdge.pooled.avgReturnPct >= 0 ? "text-buy" : "text-sell")}>
                                    {r.historicalEdge.pooled.avgReturnPct >= 0 ? "+" : ""}{r.historicalEdge.pooled.avgReturnPct}%
                                  </span>{" "}
                                  — a far more reliable sample than one stock&apos;s own history.
                                </>
                              )}{" "}
                              Past frequency isn&apos;t a guarantee — and on simulated (Sim-badged) stocks this number is
                              inflated by the mock data&apos;s built-in trend bias, not a real edge.
                            </p>
                          ) : (
                            <p className="mt-1 text-[13px] leading-relaxed text-dim">
                              This setup has not fired on this stock&apos;s own history yet.
                              {r.historicalEdge.pooled && (
                                <>
                                  {" "}Pooled across the {r.historicalEdge.pooled.stocks} stocks in this scan it fired{" "}
                                  <span className="font-mono">{r.historicalEdge.pooled.occurrences}</span> times: in profit{" "}
                                  <span className="font-mono font-medium">{r.historicalEdge.pooled.hitRate}%</span> of the time, averaging{" "}
                                  <span className="font-mono">{r.historicalEdge.pooled.avgReturnPct >= 0 ? "+" : ""}{r.historicalEdge.pooled.avgReturnPct}%</span>.
                                </>
                              )}
                            </p>
                          )}
                        </>
                      )}

                      {onAnalyze && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onAnalyze(r.stock);
                          }}
                          className="mt-3 flex items-center gap-1.5 rounded-sm border border-line/40 px-3 py-1.5 text-[12px] text-dim hover:border-buy/40 hover:text-ink"
                        >
                          <ScanSearch size={13} /> Full analysis for {r.stock.symbol}
                        </button>
                      )}
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/10 pt-2">
      <p className="text-[10.5px] text-dim">Showing {sorted.length === 0 ? 0 : safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, sorted.length)} of {sorted.length} matches · 8 per page</p>
      <div className="flex items-center gap-1.5">
        <button type="button" disabled={safePage === 0} onClick={() => setPage(Math.max(0, safePage - 1))} className="inline-flex items-center gap-1 rounded-sm border border-line/25 px-2 py-1 text-[10.5px] text-dim hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"><ChevronLeft size={12} /> Prev</button>
        <span className="min-w-[58px] text-center font-mono text-[10px] text-dim">{safePage + 1} / {pageCount}</span>
        <button type="button" disabled={safePage >= pageCount - 1} onClick={() => setPage(Math.min(pageCount - 1, safePage + 1))} className="inline-flex items-center gap-1 rounded-sm border border-line/25 px-2 py-1 text-[10.5px] text-dim hover:text-ink disabled:cursor-not-allowed disabled:opacity-35">Next <ChevronRight size={12} /></button>
      </div>
    </div>
    </div>
  );
}
