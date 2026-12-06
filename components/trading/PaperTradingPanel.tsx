"use client";

import { ReactNode, useState, useSyncExternalStore } from "react";
import clsx from "clsx";
import { Wallet, X } from "lucide-react";
import GlassCard from "@/components/GlassCard";
import { usePaper } from "@/lib/paper/usePaper";
import { paperStore } from "@/lib/paper/store";
import { isMarketOpen, summarize, DEFAULT_CAPITAL } from "@/lib/paper/engine";
import type { Order, OrderStatus, Side } from "@/lib/paper/types";
import type { TradeTarget } from "./OrderTicket";
import CloudSyncBar from "./CloudSyncBar";
import ChartButton from "@/components/charts/ChartButton";

type Tab = "positions" | "orders" | "holdings" | "trades" | "funds";

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${inr(Math.abs(n))}`;
const pnlClass = (n: number) => (n > 0.004 ? "text-buy" : n < -0.004 ? "text-sell" : "text-dim");
const time = (ts: number) => new Date(ts).toLocaleTimeString("en-IN", { hour12: false, timeZone: "Asia/Kolkata" });
const isOpenOrder = (o: Order) => o.status === "OPEN" || o.status === "TRIGGER_PENDING";

// Market-open indicator: a tiny clock store so no impure Date.now() happens during render.
const clock = {
  subscribe(cb: () => void) {
    const id = setInterval(cb, 15000);
    return () => clearInterval(id);
  },
  snapshot: () => isMarketOpen(Date.now()),
  server: () => false,
};

const STATUS_STYLE: Record<OrderStatus, string> = {
  COMPLETE: "bg-buy/15 text-buy",
  OPEN: "bg-watch/15 text-watch",
  TRIGGER_PENDING: "bg-watch/15 text-watch",
  CANCELLED: "bg-dim/15 text-dim",
  REJECTED: "bg-sell/15 text-sell",
};

function Th({ children, right }: { children?: ReactNode; right?: boolean }) {
  return <th className={clsx("px-3 py-2.5 font-medium", right && "text-right")}>{children}</th>;
}
function Td({ children, right, className }: { children?: ReactNode; right?: boolean; className?: string }) {
  return <td className={clsx("px-3 py-2.5", right && "text-right font-mono tnum", className)}>{children}</td>;
}
function Table({ head, children, empty }: { head: ReactNode; children: ReactNode; empty?: string }) {
  return (
    <div className="overflow-x-auto rounded-sm border border-line/15">
      <table className="w-full min-w-[760px] text-left text-[12.5px]">
        <thead>
          <tr className="border-b border-line/15 bg-panel2 font-mono text-[10.5px] uppercase tracking-wider text-dim">{head}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
      {empty && <p className="px-4 py-8 text-center text-dim">{empty}</p>}
    </div>
  );
}
function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-sm border border-line/15 bg-panel2/50 px-3.5 py-2.5">
      <div className="font-mono text-[10px] uppercase tracking-widest text-dim">{label}</div>
      <div className={clsx("mt-1 font-mono text-[15px] tnum", tone ?? "text-ink")}>{value}</div>
    </div>
  );
}
const smallBtn = "rounded-sm border border-line/40 px-2 py-1 text-[11.5px] text-dim hover:border-buy/40 hover:text-ink";

export default function PaperTradingPanel({
  onTrade,
  onChart,
  onModify,
  onNotice,
}: {
  onTrade: (target: TradeTarget, side: Side) => void;
  onChart?: (symbol: string, name: string) => void;
  onModify: (order: Order) => void;
  onNotice: (message: string, tone: "ok" | "warn") => void;
}) {
  const { state, marks, cloud } = usePaper();
  const loadingCloud = cloud.configured && cloud.email !== null && !cloud.ready;
  const marketOpen = useSyncExternalStore(clock.subscribe, clock.snapshot, clock.server);
  const [tab, setTab] = useState<Tab>("positions");
  const [capitalStr, setCapitalStr] = useState(String(DEFAULT_CAPITAL));

  const prices = Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, v.ltp]));
  const sum = summarize(state, prices);
  const orders = [...state.orders].reverse();
  const trades = [...state.trades].reverse();
  const openPositions = state.positions.filter((p) => p.qty !== 0);
  const closedPositions = state.positions.filter((p) => p.qty === 0 && (p.realized !== 0 || p.charges !== 0));
  const holdings = state.positions.filter((p) => p.product === "CNC" && p.qty > 0);
  const openOrderCount = state.orders.filter(isOpenOrder).length;
  const ltpOf = (symbol: string, fallback: number) => marks[symbol]?.ltp ?? fallback;

  const target = (symbol: string, name: string, fallback: number): TradeTarget => ({ symbol, name, ltp: ltpOf(symbol, fallback), changePct: marks[symbol]?.changePct });

  function exit(symbol: string, product: "MIS" | "CNC") {
    const r = paperStore.squareOff(symbol, product);
    if (!r) onNotice(`No live price for ${symbol} yet — try again in a moment.`, "warn");
    else if (r.error) onNotice(r.error, "warn");
    else onNotice(`${symbol} position closed at ${inr(r.order.filledPrice ?? 0)}.`, "ok");
  }

  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "positions", label: "Positions", count: openPositions.length },
    { id: "orders", label: "Orders", count: openOrderCount },
    { id: "holdings", label: "Holdings", count: holdings.length },
    { id: "trades", label: "Trades", count: state.trades.length },
    { id: "funds", label: "Funds" },
  ];

  return (
    <GlassCard className="p-5" glow={false}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-[18px] text-ink">
            <Wallet size={17} className="text-buy" /> Paper Trading
            <span className="rounded-sm bg-watch/15 px-1.5 py-0.5 font-mono text-[9.5px] uppercase tracking-wider text-watch">Virtual money</span>
          </h2>
          <p className="mt-1 text-[12px] text-dim">
            Practise with live prices and broker-style orders, margin and charges. Nothing here touches a real broker or real funds.
          </p>
        </div>
        <span className={clsx("rounded-sm px-2 py-1 font-mono text-[10.5px] uppercase tracking-wider", marketOpen ? "bg-buy/15 text-buy" : "bg-dim/15 text-dim")}>
          NSE {marketOpen ? "open" : "closed"}
          {!marketOpen && !state.settings.enforceMarketHours && " · practice mode"}
        </span>
      </div>

      <CloudSyncBar />

      {loadingCloud ? (
        <p className="mt-6 rounded-sm border border-line/15 px-4 py-8 text-center text-[13px] text-dim">Loading your cloud account…</p>
      ) : (
      <>
      <div className="mt-4 grid grid-cols-2 gap-2.5 md:grid-cols-4">
        <Stat label="Equity" value={inr(sum.equity)} />
        <Stat label="Total P&L" value={signed(sum.totalPnl)} tone={pnlClass(sum.totalPnl)} />
        <Stat label="Open P&L" value={signed(sum.unrealized)} tone={pnlClass(sum.unrealized)} />
        <Stat label="Available funds" value={inr(Math.max(0, sum.available))} />
      </div>

      <div role="tablist" aria-label="Paper trading sections" className="mt-5 flex flex-wrap gap-1.5 border-b border-line/15 pb-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={clsx("rounded-sm px-3 py-1.5 text-[12.5px] transition", tab === t.id ? "bg-buy/15 text-buy" : "text-dim hover:text-ink")}
          >
            {t.label}
            {t.count !== undefined && t.count > 0 && <span className="ml-1.5 font-mono text-[10.5px] opacity-80">{t.count}</span>}
          </button>
        ))}
      </div>

      <div className="mt-4" role="tabpanel">
        {tab === "positions" && (
          <div className="space-y-3">
            <Table
              head={<><Th>Stock</Th><Th>Product</Th><Th right>Qty</Th><Th right>Avg</Th><Th right>LTP</Th><Th right>P&amp;L</Th><Th right>Actions</Th></>}
              empty={openPositions.length + closedPositions.length === 0 ? "No positions yet. Use the Trade button next to any stock to place your first paper order." : undefined}
            >
              {[...openPositions, ...closedPositions].map((p) => {
                const ltp = ltpOf(p.symbol, p.avgPrice);
                const open = p.qty !== 0;
                const pnl = (open ? p.qty * (ltp - p.avgPrice) : 0) + p.realized - p.charges;
                return (
                  <tr key={`${p.symbol}-${p.product}`} className={clsx("border-b border-line/10", !open && "opacity-60")}>
                    <Td><span className="text-ink">{p.symbol}</span> <span className="text-dim">{p.name}</span></Td>
                    <Td><span className="font-mono text-[11px] text-dim">{p.product === "MIS" ? "Intraday" : "Delivery"}</span></Td>
                    <Td right className={p.qty > 0 ? "text-buy" : p.qty < 0 ? "text-sell" : "text-dim"}>{p.qty}</Td>
                    <Td right>{open ? p.avgPrice.toFixed(2) : "—"}</Td>
                    <Td right>{ltp.toFixed(2)}</Td>
                    <Td right className={pnlClass(pnl)}>{signed(pnl)}</Td>
                    <Td right>
                      {open ? (
                        <span className="inline-flex gap-1.5 font-sans">
                          {onChart && <ChartButton symbol={p.symbol} compact onClick={() => onChart(p.symbol, p.name)} />}
                          <button className={smallBtn} onClick={() => onTrade(target(p.symbol, p.name, ltp), p.qty > 0 ? "BUY" : "SELL")}>Add</button>
                          <button className={clsx(smallBtn, "hover:border-sell/50")} onClick={() => exit(p.symbol, p.product)}>Exit</button>
                        </span>
                      ) : (
                        <span className="text-dim">closed</span>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </Table>
            <p className="text-[11.5px] text-dim">P&amp;L includes realised profit/loss and estimated charges. Intraday positions are not auto-closed unless “Enforce market hours” is on (Funds tab).</p>
            {openPositions.length > 0 && (
              <button
                className={clsx(smallBtn, "hover:border-sell/50")}
                onClick={() => {
                  if (window.confirm("Close ALL open positions at the current price?")) {
                    paperStore.squareOffAll();
                    onNotice("All open positions closed.", "ok");
                  }
                }}
              >
                Square off all positions
              </button>
            )}
          </div>
        )}

        {tab === "orders" && (
          <div className="space-y-3">
            <Table
              head={<><Th>Time</Th><Th>Order</Th><Th>Stock</Th><Th>Side</Th><Th>Type</Th><Th right>Qty</Th><Th right>Price</Th><Th right>Trigger</Th><Th>Status</Th><Th right>Actions</Th></>}
              empty={orders.length === 0 ? "No orders yet." : undefined}
            >
              {orders.map((o) => (
                <tr key={o.id} className="border-b border-line/10 align-top">
                  <Td className="font-mono text-dim">{time(o.placedAt)}</Td>
                  <Td className="font-mono text-dim">{o.id}{o.tag && <div className="font-sans text-[10.5px]">{o.tag}</div>}</Td>
                  <Td className="text-ink">{o.symbol}</Td>
                  <Td className={o.side === "BUY" ? "text-buy" : "text-sell"}>{o.side}</Td>
                  <Td><span className="font-mono text-[11px] text-dim">{o.type.replace("_", "-")} · {o.product}</span></Td>
                  <Td right>{o.qty}</Td>
                  <Td right>{o.status === "COMPLETE" ? o.filledPrice?.toFixed(2) : o.price?.toFixed(2) ?? "MKT"}</Td>
                  <Td right>{o.trigger?.toFixed(2) ?? "—"}</Td>
                  <Td>
                    <span className={clsx("rounded-sm px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider", STATUS_STYLE[o.status])}>{o.status.replace("_", " ")}</span>
                    {o.message && o.status !== "COMPLETE" && <div className="mt-1 max-w-[220px] text-[10.5px] text-dim">{o.message}</div>}
                  </Td>
                  <Td right>
                    {isOpenOrder(o) && (
                      <span className="inline-flex gap-1.5 font-sans">
                        <button className={smallBtn} onClick={() => onModify(o)}>Modify</button>
                        <button className={clsx(smallBtn, "hover:border-sell/50")} onClick={() => paperStore.cancel(o.id)}>Cancel</button>
                      </span>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
            {openOrderCount > 1 && (
              <button className={smallBtn} onClick={() => paperStore.cancelAll()}>Cancel all open orders</button>
            )}
          </div>
        )}

        {tab === "holdings" && (
          <Table
            head={<><Th>Stock</Th><Th right>Qty</Th><Th right>Avg</Th><Th right>LTP</Th><Th right>Invested</Th><Th right>Current</Th><Th right>P&amp;L</Th><Th right>Day</Th><Th right>Actions</Th></>}
            empty={holdings.length === 0 ? "No delivery holdings. Buy with the Delivery (CNC) product to hold shares." : undefined}
          >
            {holdings.map((p) => {
              const ltp = ltpOf(p.symbol, p.avgPrice);
              const invested = p.qty * p.avgPrice;
              const current = p.qty * ltp;
              const pnl = current - invested;
              const day = marks[p.symbol]?.changePct ?? 0;
              return (
                <tr key={p.symbol} className="border-b border-line/10">
                  <Td><span className="text-ink">{p.symbol}</span> <span className="text-dim">{p.name}</span></Td>
                  <Td right>{p.qty}</Td>
                  <Td right>{p.avgPrice.toFixed(2)}</Td>
                  <Td right>{ltp.toFixed(2)}</Td>
                  <Td right>{inr(invested)}</Td>
                  <Td right>{inr(current)}</Td>
                  <Td right className={pnlClass(pnl)}>{signed(pnl)} <span className="text-[10.5px]">({((pnl / invested) * 100).toFixed(2)}%)</span></Td>
                  <Td right className={pnlClass(day)}>{day >= 0 ? "+" : ""}{day.toFixed(2)}%</Td>
                  <Td right>
                    <span className="inline-flex gap-1.5 font-sans">
                      {onChart && <ChartButton symbol={p.symbol} compact onClick={() => onChart(p.symbol, p.name)} />}
                      <button className={smallBtn} onClick={() => onTrade(target(p.symbol, p.name, ltp), "BUY")}>Buy more</button>
                      <button className={clsx(smallBtn, "hover:border-sell/50")} onClick={() => onTrade(target(p.symbol, p.name, ltp), "SELL")}>Sell</button>
                    </span>
                  </Td>
                </tr>
              );
            })}
          </Table>
        )}

        {tab === "trades" && (
          <Table
            head={<><Th>Time</Th><Th>Trade</Th><Th>Stock</Th><Th>Side</Th><Th>Product</Th><Th right>Qty</Th><Th right>Price</Th><Th right>Charges</Th></>}
            empty={trades.length === 0 ? "No executed trades yet." : undefined}
          >
            {trades.map((t) => (
              <tr key={t.id} className="border-b border-line/10">
                <Td className="font-mono text-dim">{time(t.time)}</Td>
                <Td className="font-mono text-dim">{t.id}</Td>
                <Td className="text-ink">{t.symbol}</Td>
                <Td className={t.side === "BUY" ? "text-buy" : "text-sell"}>{t.side}</Td>
                <Td><span className="font-mono text-[11px] text-dim">{t.product}</span></Td>
                <Td right>{t.qty}</Td>
                <Td right>{t.price.toFixed(2)}</Td>
                <Td right>{inr(t.charges)}</Td>
              </tr>
            ))}
          </Table>
        )}

        {tab === "funds" && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
              <Stat label="Starting capital" value={inr(sum.startingCapital)} />
              <Stat label="Cash balance" value={inr(sum.cash)} />
              <Stat label="Margin used (positions)" value={inr(sum.positionMargin)} />
              <Stat label="Blocked by open orders" value={inr(sum.blockedByOrders)} />
              <Stat label="Available to trade" value={inr(Math.max(0, sum.available))} />
              <Stat label="Realised P&L (net)" value={signed(sum.realizedNet)} tone={pnlClass(sum.realizedNet)} />
              <Stat label="Unrealised P&L" value={signed(sum.unrealized)} tone={pnlClass(sum.unrealized)} />
              <Stat label="Charges paid" value={inr(sum.charges)} />
            </div>

            <label className="flex cursor-pointer items-start gap-2.5 text-[12.5px] text-ink">
              <input type="checkbox" className="mt-0.5" checked={state.settings.enforceMarketHours} onChange={(e) => paperStore.setEnforceMarketHours(e.target.checked)} />
              <span>
                Enforce market hours
                <span className="block text-[11.5px] text-dim">
                  Off (default): practise any time. On: orders only work Mon–Fri 9:15–15:30 IST and intraday positions auto square-off at 15:20, like a real broker.
                </span>
              </span>
            </label>

            <div className="flex flex-wrap items-end gap-3 border-t border-line/15 pt-4">
              <div>
                <label htmlFor="reset-capital" className="font-mono text-[10.5px] uppercase tracking-widest text-dim">Reset account with capital (₹)</label>
                <input
                  id="reset-capital"
                  inputMode="numeric"
                  value={capitalStr}
                  onChange={(e) => setCapitalStr(e.target.value)}
                  className="mt-1.5 block w-44 rounded-sm border border-line/30 bg-panel2 px-3 py-2 font-mono text-[13px] text-ink outline-none focus:border-buy/50"
                />
              </div>
              <button
                className={clsx(smallBtn, "py-2 hover:border-sell/50")}
                onClick={() => {
                  const capital = Number(capitalStr.replace(/,/g, ""));
                  if (!Number.isFinite(capital) || capital < 1000) return onNotice("Enter a starting capital of at least ₹1,000.", "warn");
                  if (window.confirm("Reset the paper account? All orders, positions and trades will be erased.")) {
                    paperStore.reset(capital);
                    onNotice(`Paper account reset with ${inr(capital)}.`, "ok");
                  }
                }}
              >
                <X size={12} className="mr-1 inline" /> Reset account
              </button>
            </div>
            <p className="text-[11.5px] text-dim">
              Fills use the last traded price (limit/stop orders trigger on price crossings, not intrabar highs/lows) and charges are estimates, so live results will differ.
              {cloud.email ? "Your account is synced to the cloud, so every device you sign in on shows the same one." : "Your account is saved in this browser only. Sign in at the top of this panel to sync it across devices."}
            </p>
          </div>
        )}
      </div>
      </>
      )}
    </GlassCard>
  );
}
