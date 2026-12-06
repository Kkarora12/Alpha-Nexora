"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ScanResult, ScanFilters, Stock } from "@/types";
import { Granularity, GRANULARITIES, defaultGranularity } from "@/lib/granularity";
import { runScan } from "@/lib/marketApi";
import { exportToCSV, exportToExcel } from "@/lib/exportResults";
import TickerTape from "@/components/TickerTape";
import ISTClock from "@/components/ISTClock";
import GlassCard from "@/components/GlassCard";
import FilterPanel from "@/components/FilterPanel";
import ScanProgress from "@/components/ScanProgress";
import ResultsTable from "@/components/ResultsTable";
import ThemeToggle from "@/components/ThemeToggle";
import GuideModal from "@/components/terminal/GuideModal";
import AllStocksTable from "@/components/AllStocksTable";
import StockAnalysisDrawer from "@/components/StockAnalysisDrawer";
import dynamic from "next/dynamic";
import OrderTicket, { TradeTarget, TradeSuggestion } from "@/components/trading/OrderTicket";
import BreakoutRuntime from "@/components/breakout/BreakoutRuntime";
import BreakoutAlertToast from "@/components/breakout/BreakoutAlertToast";
import { useBreakout } from "@/lib/breakout/useBreakout";
import { dashboardStore } from "@/lib/dashboard/store";
import { Activity, BarChart3, Bell, BookOpen, Gauge, Layers3, LayoutGrid, Search, WalletCards, Zap } from "lucide-react";
import PaperTradingPanel from "@/components/trading/PaperTradingPanel";
import PaperTradingRuntime from "@/components/trading/PaperTradingRuntime";
import type { Order, Side } from "@/lib/paper/types";

// The dashboard (and its canvas chart library) only loads when someone opens it.
const ChartDashboard = dynamic(() => import("@/components/dashboard/ChartDashboard"), { ssr: false });
import { Download, FileSpreadsheet, RefreshCw, AlertTriangle } from "lucide-react";
import clsx from "clsx";

const DEFAULT_FILTERS: ScanFilters = {
  indicators: ["RSI", "MACD", "EMA_CROSS"],
  aiStrategies: [],
};

export default function MarketScannerPage() {
  const [granularity, setGranularity] = useState<Granularity>(defaultGranularity());
  const [filters, setFilters] = useState<ScanFilters>(DEFAULT_FILTERS);
  const [search, setSearch] = useState("");
  const [autoRefreshSec, setAutoRefreshSec] = useState(0);
  const [guideOpen, setGuideOpen] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [results, setResults] = useState<ScanResult[] | null>(null);
  const [providers, setProviders] = useState<string[]>([]);
  const [lastScanAt, setLastScanAt] = useState<string | null>(null);

  const [scanError, setScanError] = useState<string | null>(null);

  // ---- paper trading ----
  type Ticket = { target: TradeTarget; side?: Side; suggestion?: TradeSuggestion; modifyOrderId?: string };
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [notice, setNotice] = useState<{ id: number; message: string; tone: "ok" | "warn" } | null>(null);
  const [dashboard, setDashboard] = useState<{ open: boolean; tab: "radar" | "alerts" }>({ open: false, tab: "radar" });
  const { unread } = useBreakout();

  const showNotice = useCallback((message: string, tone: "ok" | "warn") => setNotice({ id: Date.now(), message, tone }), []);

  // auto-dismiss the toast (the id changes per notice, so a new one restarts the timer)
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  function openTradeForStock(stock: Stock, suggestion?: TradeSuggestion) {
    setTicket({ target: { symbol: stock.symbol, name: stock.name, ltp: stock.ltp, changePct: stock.changePct }, suggestion });
  }
  function openTradeForResult(r: ScanResult) {
    openTradeForStock(r.stock, { signal: r.signal, entry: r.entry, stopLoss: r.stopLoss, target: r.target, strategy: r.strategyUsed });
  }
  function openTradeForTarget(target: TradeTarget, side: Side) {
    setTicket({ target, side });
  }
  // Every "Chart" button shows just that stock (it replaces the chart that was open, so clicks don't pile up).
  // More charts can still be added side by side from inside the dashboard.
  function openChart(symbol: string, name: string) {
    dashboardStore.init();
    dashboardStore.openOnly(symbol, name);
    setDashboard((d) => ({ ...d, open: true }));
  }
  function openTicketFromChart(target: TradeTarget, side: Side, suggestion?: TradeSuggestion) {
    setTicket({ target, side, suggestion });
  }
  function openModify(order: Order) {
    setTicket({ target: { symbol: order.symbol, name: order.name, ltp: order.price ?? order.trigger ?? 0 }, modifyOrderId: order.id });
  }
  const [exportError, setExportError] = useState<string | null>(null);

  const scanController = useRef<AbortController | null>(null);
  const [analyzingStock, setAnalyzingStock] = useState<Stock | null>(null);

  // Switching granularity clears the results -- stale results from the other
  // mode would be misleading (different stop/target distances, etc.) -- and
  // cancels any scan still running so it can't write into the new mode.
  function handleGranularityChange(next: Granularity) {
    if (next === granularity) return;
    scanController.current?.abort();
    scanController.current = null;
    setScanning(false);
    setResults(null);
    setLastScanAt(null);
    setScanError(null);
    setGranularity(next);
  }

  useEffect(() => () => scanController.current?.abort(), []);

  function handleAnalyze(stock: Stock) {
    setAnalyzingStock(stock);
  }

  const handleScan = useCallback(async () => {
    if (scanController.current) return; // a scan is already running (e.g. auto-refresh firing mid-scan)
    const controller = new AbortController();
    scanController.current = controller;
    setScanning(true);
    setScanError(null);
    try {
      const { results: scanResults, providers: usedProviders, scannedAt } = await runScan(filters, granularity, {
        signal: controller.signal,
      });
      await new Promise((r) => setTimeout(r, 350)); // let the progress stages read as a deliberate pipeline
      if (controller.signal.aborted) return;
      setResults(scanResults);
      setProviders(usedProviders);
      setLastScanAt(scannedAt);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) return;
      console.error("[scan] failed:", err);
      setScanError("The scan failed unexpectedly. Please try again.");
    } finally {
      // only the scan that still owns the slot may release it
      if (scanController.current === controller) {
        scanController.current = null;
        setScanning(false);
      }
    }
  }, [filters, granularity]);

  useEffect(() => {
    if (autoRefreshSec <= 0) return;
    const timer = setInterval(handleScan, autoRefreshSec * 1000);
    return () => clearInterval(timer);
  }, [autoRefreshSec, handleScan]);

  async function handleExport(kind: "csv" | "excel") {
    setExportError(null);
    try {
      if (kind === "csv") exportToCSV(visibleResults);
      else await exportToExcel(visibleResults);
    } catch (err) {
      console.error("[export] failed:", err);
      setExportError("Export failed. Please try again.");
    }
  }

  const visibleResults = (results ?? []).filter((r) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return r.stock.name.toLowerCase().includes(q) || r.stock.symbol.toLowerCase().includes(q);
  });

  const gCfg = GRANULARITIES[granularity];

  return (
    <div className="signature-shell min-h-screen bg-void text-ink">
      <TickerTape />

      <div className="flex min-h-[calc(100vh-2rem)]">
        <aside className="app-sidebar sticky top-0 hidden h-[calc(100vh-2rem)] w-[248px] shrink-0 flex-col border-r border-line/15 bg-panel/70 px-4 py-5 lg:flex">
          <div className="mb-8 flex items-center gap-3 px-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-buy/25 bg-buy/10 font-mono text-[12px] font-extrabold tracking-[-0.08em] text-buy">NX</span>
            <div className="min-w-0">
              <div className="font-display text-[15px] font-semibold tracking-tight text-ink">Alpha Nexora</div>
              <div className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.18em] text-dim">Market intelligence</div>
            </div>
          </div>

          <div className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-dim">Workspace</div>
          <nav className="flex flex-col gap-1" aria-label="Main navigation">
            <a href="#market-universe" className="sidebar-link sidebar-link-active"><LayoutGrid size={16} /> Market overview</a>
            <a href="#scanner-controls" className="sidebar-link"><Search size={16} /> Scanner</a>
            <button onClick={() => setDashboard({ open: true, tab: "radar" })} className="sidebar-link text-left"><Activity size={16} /> Chart workspace</button>
            <button onClick={() => setDashboard({ open: true, tab: "alerts" })} className="sidebar-link justify-between text-left">
              <span className="flex items-center gap-3"><Bell size={16} /> Breakout alerts</span>
              {unread > 0 && <span className="rounded-md bg-sell/15 px-1.5 py-0.5 font-mono text-[10px] text-sell">{unread > 99 ? "99+" : unread}</span>}
            </button>
            <a href="#paper-trading" className="sidebar-link"><WalletCards size={16} /> Paper trading</a>
          </nav>

          <div className="mt-8 px-2 pb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-dim">Market tools</div>
          <nav className="flex flex-col gap-1">
            <a href="#scan-results" className="sidebar-link"><BarChart3 size={16} /> Signal results</a>
            <a href="#scanner-controls" className="sidebar-link"><Layers3 size={16} /> Strategy filters</a>
          </nav>

          <div className="mt-auto rounded-xl border border-line/15 bg-panel2/60 p-3">
            <div className="flex items-center gap-2 text-[11px] font-medium text-ink">
              <span className="h-2 w-2 rounded-full bg-buy shadow-[0_0_10px_rgba(36,199,138,0.5)]" />
              Scanner ready
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-dim">Market signals are analytical tools, not investment advice.</p>
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="app-topbar sticky top-0 z-30 flex min-h-[68px] items-center justify-between border-b border-line/15 bg-void/85 px-4 backdrop-blur-xl sm:px-6 xl:px-9">
            <div className="flex min-w-0 items-center gap-3">
              <div className="lg:hidden flex h-9 w-9 items-center justify-center rounded-xl border border-buy/25 bg-buy/10 font-mono text-[12px] font-extrabold tracking-[-0.08em] text-buy">NX</div>
              <div className="min-w-0">
                <div className="text-[13px] font-semibold text-ink">Market scanner</div>
                <div className="mt-0.5 hidden text-[11px] text-dim sm:block">NSE · Technical signal intelligence</div>
              </div>
            </div>
            <div className="flex items-center gap-2 sm:gap-3">
              <ISTClock className="hidden rounded-lg border border-line/15 bg-panel/70 px-3 py-2 font-mono text-[10px] tabular-nums text-dim md:inline-flex" />
              <span className={clsx(
                "hidden items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider sm:inline-flex",
                granularity === "5m" ? "border-watch/30 bg-watch/10 text-watch" : "border-buy/25 bg-buy/10 text-buy"
              )}>
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {gCfg.shortLabel} · {granularity === "5m" ? "Scalp" : "Swing"}
              </span>
              <button
                onClick={() => setDashboard({ open: true, tab: "radar" })}
                className="topbar-action hidden sm:inline-flex"
              >
                <LayoutGrid size={14} /> Workspace
              </button>
              <button
                onClick={() => setDashboard({ open: true, tab: "alerts" })}
                aria-label={unread > 0 ? `Breakout alerts, ${unread} unread` : "Breakout alerts"}
                className="topbar-icon relative"
              >
                <Bell size={16} />
                {unread > 0 && <span className="absolute -right-1 -top-1 min-w-[16px] rounded-full bg-sell px-1 text-center font-mono text-[9px] leading-4 text-white">{unread > 99 ? "99+" : unread}</span>}
              </button>
              <button onClick={() => setGuideOpen(true)} className="topbar-action" aria-label="Open user guide"><BookOpen size={14} /> Guide</button>
              <ThemeToggle />
            </div>
          </header>

          <nav className="mobile-section-nav flex items-center gap-1 overflow-x-auto border-b border-line/10 bg-panel/60 px-3 py-2 lg:hidden" aria-label="Mobile navigation">
            <a href="#market-universe" className="whitespace-nowrap rounded-lg bg-buy/10 px-3 py-2 text-[11px] font-medium text-buy">Market</a>
            <a href="#scanner-controls" className="whitespace-nowrap rounded-lg px-3 py-2 text-[11px] font-medium text-dim hover:bg-panel2 hover:text-ink">Scanner</a>
            <a href="#scan-results" className="whitespace-nowrap rounded-lg px-3 py-2 text-[11px] font-medium text-dim hover:bg-panel2 hover:text-ink">Signals</a>
            <a href="#paper-trading" className="whitespace-nowrap rounded-lg px-3 py-2 text-[11px] font-medium text-dim hover:bg-panel2 hover:text-ink">Paper trading</a>
            <button onClick={() => setDashboard({ open: true, tab: "radar" })} className="whitespace-nowrap rounded-lg px-3 py-2 text-[11px] font-medium text-dim hover:bg-panel2 hover:text-ink">Charts</button>
          </nav>

          <main className="w-full max-w-none space-y-6 px-4 py-6 sm:px-6 lg:px-8 xl:px-10">
            <section className="dashboard-intro relative overflow-hidden rounded-2xl border border-line/15 bg-panel px-5 py-6 sm:px-7 sm:py-7">
              <div className="pointer-events-none absolute -right-20 -top-28 h-72 w-72 rounded-full bg-buy/[0.06] blur-3xl" />
              <div className="relative flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
                <div className="max-w-2xl">
                  <div className="mb-3 inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-buy">
                    <span className="h-1.5 w-1.5 animate-pulseLine rounded-full bg-buy" />
                    Market intelligence workspace
                  </div>
                  <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-[30px]">Find your next market setup.</h1>
                  <p className="mt-2 max-w-xl text-[13px] leading-6 text-dim">
                    Scan the NSE universe, evaluate technical signals and review trade setups from one focused workspace.
                  </p>
                  {lastScanAt && !scanning && (
                    <p className="mt-3 text-[11px] text-dim">
                      Last scan {new Date(lastScanAt).toLocaleTimeString("en-IN")} · {providers.join(", ")}
                      {autoRefreshSec > 0 && ` · refresh every ${autoRefreshSec}s`}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => handleGranularityChange(granularity === "1h" ? "5m" : "1h")}
                    className="topbar-action"
                    title="Switch scanning timeframe"
                  >
                    <Gauge size={14} /> {gCfg.shortLabel} · {granularity === "5m" ? "Scalp" : "Swing"}
                  </button>
                  <button
                    onClick={handleScan}
                    disabled={scanning}
                    className="primary-action"
                  >
                    {scanning ? <RefreshCw size={16} className="animate-spin" /> : <Zap size={16} />}
                    {scanning ? "Scanning market…" : "Run market scan"}
                  </button>
                </div>
              </div>
              <div className="relative mt-6 grid grid-cols-1 gap-3 border-t border-line/10 pt-5 sm:grid-cols-3">
                <div className="rounded-xl bg-panel2/55 px-4 py-3">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.15em] text-dim">Universe</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-ink">NSE equities</div>
                  <div className="mt-0.5 text-[11px] text-dim">Stocks available to scan</div>
                </div>
                <div className="rounded-xl bg-panel2/55 px-4 py-3">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.15em] text-dim">Scan timeframe</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-ink">{gCfg.label}</div>
                  <div className="mt-0.5 text-[11px] text-dim">{granularity === "5m" ? "Intraday scalp setups" : "Swing trade setups"}</div>
                </div>
                <div className="rounded-xl bg-panel2/55 px-4 py-3">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.15em] text-dim">Latest scan</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-ink">{results ? visibleResults.length : "—"}</div>
                  <div className="mt-0.5 text-[11px] text-dim">{results ? "Matching setups" : "No scan results yet"}</div>
                </div>
              </div>
            </section>

            <section id="market-universe" className="scroll-mt-24">
              <div className="section-heading">
                <div><span className="section-kicker">01 / Market coverage</span><h2>Market universe</h2></div>
                <span className="section-meta">NSE stocks</span>
              </div>
              <AllStocksTable onAnalyze={handleAnalyze} onTrade={(stock) => openTradeForStock(stock)} onChart={(s) => openChart(s.symbol, s.name)} granularity={granularity} />
            </section>

            <section id="paper-trading" aria-label="Paper trading" className="scroll-mt-24">
              <div className="section-heading">
                <div><span className="section-kicker">04 / Simulation</span><h2>Paper trading</h2></div>
                <span className="section-meta">Simulated orders · No broker execution</span>
              </div>
              <PaperTradingPanel onTrade={openTradeForTarget} onChart={(symbol, name) => openChart(symbol, name)} onModify={openModify} onNotice={showNotice} />
            </section>

            <section id="scanner-controls" className="scroll-mt-24">
              <div className="section-heading">
                <div><span className="section-kicker">02 / Configure</span><h2>Scanner controls</h2></div>
                <span className="section-meta">Indicators · Strategies · Refresh</span>
              </div>
              <FilterPanel
                filters={filters}
                onFiltersChange={setFilters}
                search={search}
                onSearchChange={setSearch}
                autoRefreshSec={autoRefreshSec}
                onAutoRefreshChange={setAutoRefreshSec}
                granularity={granularity}
                onGranularityChange={handleGranularityChange}
              />
            </section>

            {scanError && (
              <div role="alert" className="flex items-center gap-2.5 rounded-xl border border-sell/30 bg-sell/10 px-4 py-3 text-[13px] text-sell">
                <AlertTriangle size={15} className="shrink-0" />
                {scanError}
              </div>
            )}

            {scanning && (
              <GlassCard className="rounded-2xl p-6">
                <ScanProgress active={scanning} />
              </GlassCard>
            )}

            {!scanning && results && (
              <section id="scan-results" className="scroll-mt-24 space-y-4">
                <div className="section-heading">
                  <div><span className="section-kicker">03 / Signal intelligence</span><h2>Scan results <span className="ml-2 align-middle font-mono text-sm font-medium text-dim">{visibleResults.length}</span></h2></div>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => handleExport("csv")} className="topbar-action"><Download size={13} /> Export CSV</button>
                    <button onClick={() => handleExport("excel")} className="topbar-action"><FileSpreadsheet size={13} /> Export Excel</button>
                  </div>
                </div>
                <p className="text-[12px] text-dim">
                  Showing <span className="font-mono text-ink">{visibleResults.length}</span> of <span className="font-mono text-ink">{results.length}</span> matched setups · {gCfg.shortLabel} candles · ATR-based stops (minimum {(gCfg.stopLossPct * 100).toFixed(1)}% SL)
                </p>
                {exportError && <p role="alert" className="text-[12px] text-sell">{exportError}</p>}
                <ResultsTable results={visibleResults} onAnalyze={handleAnalyze} onTrade={openTradeForResult} onChart={(s) => openChart(s.symbol, s.name)} />
              </section>
            )}

            {!scanning && !results && (
              <section id="scan-results" className="rounded-2xl border border-dashed border-line/25 bg-panel/45 px-6 py-12 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-buy/20 bg-buy/10 text-buy"><Search size={20} /></div>
                <h2 className="mt-4 text-[15px] font-semibold text-ink">Your signal feed is ready</h2>
                <p className="mx-auto mt-2 max-w-md text-[12px] leading-6 text-dim">Choose your indicators or strategies, then run a market scan to review BUY, SELL and WATCH setups across the available universe.</p>
                <button onClick={handleScan} disabled={scanning} className="primary-action mx-auto mt-5"><Zap size={14} /> Run your first scan</button>
              </section>
            )}



            <footer className="border-t border-line/15 pt-5 pb-2">
              <p className="mx-auto max-w-4xl text-[10.5px] leading-relaxed text-dim">
                Trading in securities involves risk. Signals are generated by automated technical analysis and are not investment advice. The &quot;Historical Edge&quot; shown for each signal is a real backtest of that exact setup against this stock&apos;s own price history — not a prediction. Past frequency of a setup working is not a guarantee it keeps working, and on simulated (Sim-badged) stocks the number is inflated by the mock generator&apos;s built-in trend bias.
                {granularity === "5m" && " In 5-minute scalp mode, short candle history means smaller backtest sample sizes — weight low-occurrence edge numbers lightly."}
              </p>
              <p className="mt-2 text-center text-[10px] text-dim">
                Charts powered by <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" className="underline hover:text-ink">TradingView Lightweight Charts™</a>.
              </p>
            </footer>
          </main>
        </div>
      </div>

      {guideOpen && <GuideModal onClose={() => setGuideOpen(false)} />}

      <StockAnalysisDrawer stock={analyzingStock} onClose={() => setAnalyzingStock(null)} onTrade={(stock) => openTradeForStock(stock)} onChart={(s) => openChart(s.symbol, s.name)} />

      <PaperTradingRuntime />
      <BreakoutRuntime granularity={granularity} />
      <BreakoutAlertToast onOpen={openChart} />
      {dashboard.open && <ChartDashboard key={dashboard.tab} initialTab={dashboard.tab} onClose={() => setDashboard((d) => ({ ...d, open: false }))} onTrade={openTicketFromChart} />}

      {ticket && (
        <OrderTicket
          key={`${ticket.target.symbol}-${ticket.modifyOrderId ?? ticket.side ?? "new"}-${ticket.suggestion?.entry ?? 0}`}
          target={ticket.target}
          initialSide={ticket.side}
          suggestion={ticket.suggestion}
          modifyOrderId={ticket.modifyOrderId}
          onClose={() => setTicket(null)}
          onDone={showNotice}
        />
      )}

      {notice && (
        <div role="status" className={clsx(
          "fixed bottom-5 left-1/2 z-[60] max-w-[92vw] -translate-x-1/2 rounded-xl border px-4 py-3 text-[13px] shadow-glass backdrop-blur",
          notice.tone === "ok" ? "border-buy/40 bg-panel text-ink" : "border-watch/40 bg-panel text-watch"
        )}>
          {notice.message}
        </div>
      )}
    </div>
  );
}
