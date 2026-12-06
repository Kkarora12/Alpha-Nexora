"use client";

import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { Bell, LayoutGrid, PanelLeftClose, PanelLeftOpen, Plus, Radar, X } from "lucide-react";
import ChartPanel from "./ChartPanel";
import ISTClock from "@/components/ISTClock";
import RadarList from "@/components/breakout/RadarList";
import AlertsFeed from "@/components/breakout/AlertsFeed";
import { dashboardStore } from "@/lib/dashboard/store";
import { useDashboard } from "@/lib/dashboard/useDashboard";
import { useBreakout } from "@/lib/breakout/useBreakout";
import { breakoutStore } from "@/lib/breakout/alertsStore";
import { UNIVERSE } from "@/lib/mockData";
import { useEscapeClose } from "@/lib/ui/useEscapeClose";
import type { Side } from "@/lib/paper/types";
import type { TradeSuggestion, TradeTarget } from "@/components/trading/OrderTicket";

export default function ChartDashboard({
  initialTab = "radar", onClose, onTrade,
}: {
  initialTab?: "radar" | "alerts";
  onClose: () => void;
  onTrade: (target: TradeTarget, side: Side, suggestion?: TradeSuggestion) => void;
}) {
  const { panels } = useDashboard();
  const { radar, alerts, unread } = useBreakout();
  const [tab, setTab] = useState<"radar" | "alerts">(initialTab);
  const [sidebar, setSidebar] = useState(true);

  useEffect(() => {
    dashboardStore.init();
  }, []);
  useEscapeClose(onClose);

  const byName = useMemo(() => new Map(UNIVERSE.map((u) => [u.symbol, u.name])), []);
  const open = (symbol: string, name?: string) => {
    dashboardStore.openOnly(symbol, name ?? byName.get(symbol) ?? symbol);
  };

  const topPre = radar.filter((r) => r.status === "PRE_BREAKOUT").slice(0, 4);

  return (
    <div role="dialog" aria-modal="true" aria-label="Chart dashboard" className="fixed inset-0 z-40 flex flex-col bg-void">
      {/* top bar */}
      <header className="flex flex-wrap items-center gap-2 border-b border-line/20 bg-panel px-3 py-2">
        <LayoutGrid size={16} className="text-buy" />
        <h2 className="font-display text-[15px] text-ink">Breakout Blitz Workspace</h2>
        <span className="hidden text-[11px] text-dim sm:inline">{panels.length ? "Breakout chart focus" : "Breakout setups only"}</span>
        <ISTClock className="hidden rounded-md border border-line/15 bg-panel2/60 px-2 py-1 font-mono text-[10px] tabular-nums text-dim md:inline-flex" />

        <div className="ml-auto flex items-center gap-1.5">
          {panels.length > 0 && <button onClick={() => dashboardStore.clear()} className="rounded-sm border border-line/30 px-2 py-1 text-[11px] text-dim hover:text-ink">Clear all</button>}
          <button onClick={() => setSidebar((v) => !v)} aria-pressed={sidebar} aria-label={sidebar ? "Hide radar and alerts" : "Show radar and alerts"} className="rounded-sm border border-line/30 p-1.5 text-dim hover:text-ink">
            {sidebar ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
          </button>
          <button onClick={onClose} aria-label="Close dashboard" className="rounded-sm p-1.5 text-dim hover:bg-panel2 hover:text-ink"><X size={18} /></button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Breakout categories live in a dedicated sidebar; the chart gets the remaining full workspace. */}
        {sidebar && (
          <aside className="flex max-h-[34vh] w-full shrink-0 flex-col border-b border-line/20 bg-panel lg:h-full lg:max-h-none lg:w-[340px] lg:border-b-0 lg:border-r lg:border-line/20">
            <div role="tablist" aria-label="Breakout radar and alerts" className="flex border-b border-line/15">
              <button role="tab" aria-selected={tab === "radar"} onClick={() => setTab("radar")} className={clsx("flex flex-1 items-center justify-center gap-1.5 px-3 py-2 text-[12px]", tab === "radar" ? "border-b-2 border-buy text-ink" : "text-dim hover:text-ink")}>
                <Radar size={13} /> Radar <span className="font-mono text-[10.5px] opacity-70">{radar.length}</span>
              </button>
              <button role="tab" aria-selected={tab === "alerts"} onClick={() => { setTab("alerts"); }} className={clsx("flex flex-1 items-center justify-center gap-1.5 px-3 py-2 text-[12px]", tab === "alerts" ? "border-b-2 border-buy text-ink" : "text-dim hover:text-ink")}>
                <Bell size={13} /> Alerts {unread > 0 ? <span className="rounded-full bg-sell px-1.5 font-mono text-[10px] text-white">{unread}</span> : <span className="font-mono text-[10.5px] opacity-70">{alerts.length}</span>}
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2.5" role="tabpanel">
              {tab === "radar" ? <RadarList radar={radar} onOpen={open} /> : <AlertsFeed onOpen={open} />}
            </div>
            {tab === "alerts" && unread > 0 && (
              <button onClick={() => breakoutStore.markAllRead()} className="border-t border-line/15 px-3 py-1.5 text-[11px] text-dim hover:text-ink">Mark all {unread} as read</button>
            )}
          </aside>
        )}

        {/* charts */}
        <main className="h-full min-h-0 min-w-0 flex-1 overflow-hidden p-2">
          {panels.length === 0 ? (
            <div className="mx-auto flex h-full max-w-xl flex-col items-center justify-center gap-4 text-center">
              <LayoutGrid size={30} className="text-dim" />
              <div>
                <p className="text-[15px] text-ink">Breakout Blitz workspace is ready</p>
                <p className="mt-1 text-[12.5px] text-dim">Choose a stock from the Breakout Blitz radar or its alerts. Other strategy results and the general stock universe are kept out of this workspace.</p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {topPre.map((r) => (
                  <button key={r.symbol} onClick={() => open(r.symbol, r.name)} className="rounded-sm border border-line/30 px-3 py-1.5 font-mono text-[12px] text-ink hover:border-buy/50">{r.symbol}</button>
                ))}
              </div>
              {topPre.length > 0 && <p className="text-[11px] text-dim">Suggested from current Breakout Blitz pre-breakout radar.</p>}
            </div>
          ) : (
            <div className="grid h-full min-h-0 min-w-0 grid-cols-1 gap-2">
              {panels.slice(0, 1).map((p) => (
                <div key={p.id} className="h-full min-h-0 min-w-0">
                  <ChartPanel
                    config={p}
                    onUpdate={(patch) => dashboardStore.update(p.id, patch)}
                    onRemove={() => dashboardStore.remove(p.id)}
                    onTrade={onTrade}
                  />
                </div>
              ))}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
