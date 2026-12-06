"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { Stock } from "@/types";
import { Granularity } from "@/lib/granularity";
import { getQuotes } from "@/lib/marketApi";
import GlassCard from "./GlassCard";
import TradeButton from "./trading/TradeButton";
import ChartButton from "./charts/ChartButton";
import { ScanSearch } from "lucide-react";

export default function AllStocksTable({
  onAnalyze,
  onTrade,
  onChart,
  granularity,
}: {
  onAnalyze: (stock: Stock) => void;
  onTrade?: (stock: Stock) => void;
  onChart?: (stock: Stock) => void;
  granularity: Granularity;
}) {
  // Remember which granularity the loaded stocks belong to: "loading" is simply
  // "what we have isn't for the granularity currently selected".
  const [loaded, setLoaded] = useState<{ granularity: Granularity; stocks: Stock[] } | null>(null);
  const [search, setSearch] = useState("");
  const [assetFilter, setAssetFilter] = useState<"ALL" | "EQUITIES" | "INDICES">("ALL");
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 10;
  const loading = loaded?.granularity !== granularity;
  const stocks = loaded?.stocks ?? [];

  useEffect(() => {
    let cancelled = false; // ignore a slow response for a granularity the user has already switched away from
    getQuotes(granularity).then(({ stocks }) => {
      if (!cancelled) setLoaded({ granularity, stocks });
    });
    return () => {
      cancelled = true;
    };
  }, [granularity]);

  const filtered = stocks.filter((s) => {
    if (assetFilter === "EQUITIES" && s.isIndex) return false;
    if (assetFilter === "INDICES" && !s.isIndex) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return s.name.toLowerCase().includes(q) || s.symbol.toLowerCase().includes(q);
  });
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visibleStocks = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const equityCount = stocks.filter((s) => !s.isIndex).length;
  const indexCount = stocks.filter((s) => s.isIndex).length;

  return (
    <GlassCard className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-mono text-[11px] uppercase tracking-widest text-dim">
            All Instruments{!loading && ` (${stocks.length})`}
          </h3>
          {!loading && <p className="mt-1 text-[10px] text-dim">{equityCount} NSE equities · {indexCount} indices · includes the Nifty 200 constituent set</p>}
        </div>
        <input
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(0); }}
          aria-label="Search all stocks by name or symbol"
          placeholder="Search by name or symbol…"
          className="w-full max-w-xs rounded-sm border border-line/40 bg-panel2 px-3 py-1.5 text-[12.5px] text-ink placeholder:text-dim sm:w-56"
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-dim">Search the universe or filter by instrument type. Full Analysis opens the existing indicator and strategy breakdown.</p>
        <div className="flex items-center gap-1" role="group" aria-label="Filter instrument type">
          {([ ["ALL", "All"], ["EQUITIES", "Equities"], ["INDICES", "Indices"] ] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={assetFilter === key} onClick={() => { setAssetFilter(key); setPage(0); }} className={clsx("rounded-sm border px-2.5 py-1 font-mono text-[10px] transition", assetFilter === key ? "border-buy/50 bg-buy/10 text-ink" : "border-line/25 text-dim hover:text-ink")}>{label}</button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="mt-4 space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-10 animate-pulse rounded-sm bg-panel2/70" />
          ))}
        </div>
      ) : (
        <>
        <div className="mt-3 w-full min-w-0 overflow-hidden rounded-sm border border-line/15">
          <table className="w-full table-fixed text-left text-[10px] sm:text-[11px]">
            <thead className="sticky top-0 z-10 bg-panel2">
              <tr className="border-b border-line/15 font-mono text-[10.5px] uppercase tracking-wider text-dim">
                <th className="w-[39%] px-2 py-2">Instrument</th>
                <th className="w-[17%] px-1 py-2 text-right">Price</th>
                <th className="w-[16%] px-1 py-2 text-right">Change</th>
                <th className="w-[28%] px-1 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleStocks.map((s) => (
                <tr key={s.symbol} className="border-b border-line/15 hover:bg-panel2/60">
                  <td className="min-w-0 px-2 py-2 text-ink">
                    <div className="min-w-0">
                      <div className="truncate font-medium" title={s.name}>{s.name}</div>
                      <div className="mt-0.5 truncate font-mono text-[9px] text-dim">{s.symbol}</div>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1">
                      <span className={clsx("rounded-sm px-1 py-0.5 font-mono text-[8px] uppercase tracking-wider", s.dataSource === "live" ? "bg-buy/10 text-buy" : "bg-dim/10 text-dim")}>{s.dataSource === "live" ? "Live" : "Sim"}</span>
                      {s.isIndex && (
                        <span className="rounded-sm bg-deepblue/40 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-ink/70">
                          Index
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-1 py-2 text-right font-mono tnum text-ink">
                    {s.ltp.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  <td className={clsx("whitespace-nowrap px-1 py-2 text-right font-mono tnum", s.changePct >= 0 ? "text-buy" : "text-sell")}>
                    {s.changePct >= 0 ? "+" : ""}{s.changePct.toFixed(2)}%
                  </td>
                  <td className="px-1 py-2 text-right">
                    <span className="inline-flex flex-wrap justify-end gap-1">
                    {onChart && <ChartButton symbol={s.symbol} compact onClick={() => onChart(s)} />}
                    {onTrade && <TradeButton symbol={s.symbol} compact disabled={s.isIndex} onClick={() => onTrade(s)} />}
                    <button
                      onClick={() => onAnalyze(s)}
                      className="inline-flex items-center gap-1 rounded-sm border border-line/40 px-1.5 py-1 text-[9px] text-dim hover:border-buy/40 hover:text-ink sm:px-2 sm:text-[10px]"
                    >
                      <ScanSearch size={12} /> Full Analysis
                    </button>
                    </span>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3.5 py-8 text-center text-dim">
                    No stocks match &quot;{search}&quot;
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10.5px] text-dim">Showing {filtered.length === 0 ? 0 : safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, filtered.length)} of {filtered.length}</p>
          <div className="flex items-center gap-1.5">
            <button type="button" disabled={safePage === 0} onClick={() => setPage(Math.max(0, safePage - 1))} className="rounded-sm border border-line/25 px-2.5 py-1 text-[10.5px] text-dim hover:text-ink disabled:opacity-35">Previous</button>
            <span className="min-w-[48px] text-center font-mono text-[10px] text-dim">{safePage + 1} / {pageCount}</span>
            <button type="button" disabled={safePage >= pageCount - 1} onClick={() => setPage(Math.min(pageCount - 1, safePage + 1))} className="rounded-sm border border-line/25 px-2.5 py-1 text-[10.5px] text-dim hover:text-ink disabled:opacity-35">Next</button>
          </div>
        </div>
        </>
      )}
    </GlassCard>
  );
}
