"use client";

import { useState } from "react";
import clsx from "clsx";
import { X, ShieldCheck } from "lucide-react";
import { usePaper } from "@/lib/paper/usePaper";
import { useEscapeClose } from "@/lib/ui/useEscapeClose";
import { paperStore } from "@/lib/paper/store";
import { MARGIN_RATE, availableFunds, openingQty, TICK_SIZE } from "@/lib/paper/engine";
import { computeCharges } from "@/lib/paper/charges";
import type { OrderInput, OrderType, Product, Side, Validity } from "@/lib/paper/types";

export type TradeTarget = { symbol: string; name: string; ltp: number; changePct?: number };
export type TradeSuggestion = { signal: "BUY" | "SELL" | "WATCH"; entry: number; stopLoss: number; target: number; strategy: string };

type Props = {
  target: TradeTarget;
  initialSide?: Side;
  suggestion?: TradeSuggestion;
  modifyOrderId?: string;
  onClose: () => void;
  onDone: (message: string, tone: "ok" | "warn") => void;
};

const toTick = (n: number) => (Math.round(n * (1 / TICK_SIZE)) / (1 / TICK_SIZE)).toFixed(2);
const inr = (n: number) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (s: string) => (s.trim() === "" ? undefined : Number(s));

function defaultLevels(side: Side, ltp: number) {
  // same floor the scanner uses when it sizes stops: ~1.5% risk, ~2.5% reward
  return side === "BUY"
    ? { sl: toTick(ltp * 0.985), tgt: toTick(ltp * 1.025) }
    : { sl: toTick(ltp * 1.015), tgt: toTick(ltp * 0.975) };
}

const ORDER_TYPES: { value: OrderType; label: string }[] = [
  { value: "MARKET", label: "Market" },
  { value: "LIMIT", label: "Limit" },
  { value: "SL", label: "SL" },
  { value: "SL_M", label: "SL-M" },
];

const fieldClass =
  "w-full rounded-sm border border-line/30 bg-panel2 px-3 py-2 font-mono text-[13px] text-ink outline-none focus:border-buy/50 disabled:opacity-40";
const labelClass = "font-mono text-[10.5px] uppercase tracking-widest text-dim";

export default function OrderTicket({ target, initialSide, suggestion, modifyOrderId, onClose, onDone }: Props) {
  const snap = usePaper();
  const existing = modifyOrderId ? snap.state.orders.find((o) => o.id === modifyOrderId) : undefined;
  const ltp = snap.marks[target.symbol]?.ltp ?? target.ltp;

  const startSide: Side = existing?.side ?? initialSide ?? (suggestion && suggestion.signal !== "WATCH" ? suggestion.signal : "BUY");
  const fromSuggestion = !existing && suggestion && suggestion.signal === startSide;
  const levels = defaultLevels(startSide, ltp);

  const [side, setSide] = useState<Side>(startSide);
  const [product, setProduct] = useState<Product>(existing?.product ?? "MIS");
  const [type, setType] = useState<OrderType>(existing?.type ?? "MARKET");
  const [qtyStr, setQtyStr] = useState(String(existing?.qty ?? 1));
  const [priceStr, setPriceStr] = useState(existing?.price !== undefined ? String(existing.price) : toTick(ltp));
  const [triggerStr, setTriggerStr] = useState(existing?.trigger !== undefined ? String(existing.trigger) : toTick(ltp));
  const [validity, setValidity] = useState<Validity>(existing?.validity ?? "DAY");
  const [attach, setAttach] = useState<boolean>(Boolean(fromSuggestion));
  const [slStr, setSlStr] = useState(fromSuggestion ? toTick(suggestion.stopLoss) : levels.sl);
  const [tgtStr, setTgtStr] = useState(fromSuggestion ? toTick(suggestion.target) : levels.tgt);
  const [error, setError] = useState<string | null>(null);

  useEscapeClose(onClose);

  const modify = Boolean(existing);
  const qty = Number(qtyStr);
  const price = num(priceStr);
  const trigger = num(triggerStr);
  const needsPrice = type === "LIMIT" || type === "SL";
  const needsTrigger = type === "SL" || type === "SL_M";

  // ---- live estimates (pure; the real validation happens on submit) ----
  const prices = Object.fromEntries(Object.entries(snap.marks).map(([k, v]) => [k, v.ltp]));
  const pos = snap.state.positions.find((p) => p.symbol === target.symbol && p.product === product);
  const ref = type === "MARKET" ? ltp : ((needsPrice ? price : trigger) ?? ltp);
  const validQty = Number.isInteger(qty) && qty > 0;
  const opening = validQty ? openingQty(pos?.qty ?? 0, side, qty) : 0;
  const marginRequired = opening * ref * MARGIN_RATE[product];
  const available = availableFunds(snap.state, prices, modifyOrderId);
  const estCharges = validQty ? computeCharges(product, side, ref * qty).total : 0;
  const maxQty = ref > 0 ? Math.max(0, Math.floor(available / (ref * MARGIN_RATE[product]))) : 0;
  const closing = validQty && opening < qty;

  function changeSide(next: Side) {
    setSide(next);
    if (!(suggestion && suggestion.signal === next)) {
      const l = defaultLevels(next, ltp);
      setSlStr(l.sl);
      setTgtStr(l.tgt);
    } else {
      setSlStr(toTick(suggestion.stopLoss));
      setTgtStr(toTick(suggestion.target));
    }
  }

  function submit() {
    setError(null);
    if (snap.cloud.configured && snap.cloud.email && !snap.cloud.ready) {
      return setError("Still loading your cloud account — please try again in a moment.");
    }
    if (existing) {
      const err = paperStore.modify(existing.id, { qty, price: needsPrice ? price : undefined, trigger: needsTrigger ? trigger : undefined }, ltp);
      if (err) return setError(err);
      onDone(`Order ${existing.id} modified.`, "ok");
      return onClose();
    }
    const input: OrderInput = {
      symbol: target.symbol,
      name: target.name,
      side,
      type,
      product,
      qty,
      price: needsPrice ? price : undefined,
      trigger: needsTrigger ? trigger : undefined,
      validity,
      bracket: attach ? { stopLoss: Number(slStr), target: Number(tgtStr) } : undefined,
      tag: fromSuggestion ? suggestion?.strategy : undefined,
    };
    const result = paperStore.place(input, ltp, target.changePct ?? 0);
    if (result.error) return setError(result.error);
    const o = result.order;
    onDone(
      o.status === "COMPLETE"
        ? `${o.id}: ${o.side} ${o.qty} ${o.symbol} executed at ${inr(o.filledPrice ?? 0)}.`
        : `${o.id}: ${o.side} ${o.qty} ${o.symbol} placed — ${o.status === "TRIGGER_PENDING" ? "waiting for trigger" : o.status.toLowerCase()}.`,
      o.status === "CANCELLED" ? "warn" : "ok"
    );
    onClose();
  }

  const buy = side === "BUY";

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${modify ? "Modify order" : `${side} ${target.symbol}`}`}
        className="h-full w-full max-w-[440px] overflow-y-auto border-l border-line/20 bg-panel shadow-glass"
        onClick={(e) => e.stopPropagation()}
      >
        <div className={clsx("flex items-start justify-between gap-3 border-b border-line/15 px-5 py-4", !modify && (buy ? "bg-buy/10" : "bg-sell/10"))}>
          <div>
            <div className="font-display text-lg text-ink">{modify ? "Modify order" : `${side} ${target.symbol}`}</div>
            <div className="mt-0.5 text-[12px] text-dim">
              {target.name} · NSE · LTP <span className="font-mono tnum text-ink">{inr(ltp)}</span>
              {target.changePct !== undefined && (
                <span className={clsx("ml-1.5 font-mono tnum", target.changePct >= 0 ? "text-buy" : "text-sell")}>
                  {target.changePct >= 0 ? "+" : ""}
                  {target.changePct.toFixed(2)}%
                </span>
              )}
            </div>
          </div>
          <button onClick={onClose} aria-label="Close order ticket" className="rounded-sm p-1.5 text-dim hover:bg-panel2 hover:text-ink">
            <X size={16} />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <div className="flex items-center gap-2 rounded-sm border border-watch/30 bg-watch/10 px-3 py-2 text-[11.5px] text-watch">
            <ShieldCheck size={14} className="shrink-0" />
            Paper trade — virtual money. Nothing is sent to a real broker.
          </div>

          {fromSuggestion && suggestion && (
            <p className="text-[12px] text-dim">
              Pre-filled from the <span className="text-ink">{suggestion.strategy}</span> scan signal (entry {inr(suggestion.entry)}). Review everything before placing.
            </p>
          )}

          {!modify && (
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Side">
              {(["BUY", "SELL"] as Side[]).map((s) => (
                <button
                  key={s}
                  onClick={() => changeSide(s)}
                  aria-pressed={side === s}
                  className={clsx(
                    "rounded-sm border py-2 font-mono text-[12px] uppercase tracking-widest transition",
                    side === s ? (s === "BUY" ? "border-buy bg-buy/20 text-buy" : "border-sell bg-sell/20 text-sell") : "border-line/30 text-dim hover:text-ink"
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {!modify && (
            <div>
              <span className={labelClass}>Product</span>
              <div className="mt-1.5 grid grid-cols-2 gap-2" role="group" aria-label="Product">
                {([
                  ["MIS", "Intraday (MIS)", "5× leverage · can short"],
                  ["CNC", "Delivery (CNC)", "Full amount · hold shares"],
                ] as [Product, string, string][]).map(([v, label, hint]) => (
                  <button
                    key={v}
                    onClick={() => setProduct(v)}
                    aria-pressed={product === v}
                    className={clsx("rounded-sm border px-3 py-2 text-left transition", product === v ? "border-buy/60 bg-buy/10 text-ink" : "border-line/30 text-dim hover:text-ink")}
                  >
                    <div className="text-[12.5px]">{label}</div>
                    <div className="text-[10.5px] text-dim">{hint}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {!modify && (
            <div>
              <span className={labelClass}>Order type</span>
              <div className="mt-1.5 grid grid-cols-4 gap-2" role="group" aria-label="Order type">
                {ORDER_TYPES.map((t) => (
                  <button
                    key={t.value}
                    onClick={() => setType(t.value)}
                    aria-pressed={type === t.value}
                    className={clsx("rounded-sm border py-1.5 font-mono text-[11.5px] transition", type === t.value ? "border-buy/60 bg-buy/10 text-ink" : "border-line/30 text-dim hover:text-ink")}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ot-qty" className={labelClass}>Quantity</label>
              <input id="ot-qty" inputMode="numeric" value={qtyStr} onChange={(e) => setQtyStr(e.target.value)} className={clsx(fieldClass, "mt-1.5")} />
              {opening > 0 && !modify && (
                <button onClick={() => setQtyStr(String(Math.max(1, maxQty)))} className="mt-1 text-[10.5px] text-dim hover:text-ink">
                  Max ≈ {maxQty.toLocaleString("en-IN")}
                </button>
              )}
            </div>
            <div>
              <label htmlFor="ot-price" className={labelClass}>Price</label>
              <input
                id="ot-price"
                inputMode="decimal"
                value={needsPrice ? priceStr : ""}
                placeholder={needsPrice ? "" : "At market"}
                disabled={!needsPrice}
                onChange={(e) => setPriceStr(e.target.value)}
                className={clsx(fieldClass, "mt-1.5")}
              />
            </div>
            <div>
              <label htmlFor="ot-trigger" className={labelClass}>Trigger price</label>
              <input
                id="ot-trigger"
                inputMode="decimal"
                value={needsTrigger ? triggerStr : ""}
                placeholder={needsTrigger ? "" : "—"}
                disabled={!needsTrigger}
                onChange={(e) => setTriggerStr(e.target.value)}
                className={clsx(fieldClass, "mt-1.5")}
              />
            </div>
            {!modify && (
              <div>
                <label htmlFor="ot-validity" className={labelClass}>Validity</label>
                <select id="ot-validity" value={validity} onChange={(e) => setValidity(e.target.value as Validity)} className={clsx(fieldClass, "mt-1.5")}>
                  <option value="DAY">Day</option>
                  <option value="IOC">IOC (fill now or cancel)</option>
                </select>
              </div>
            )}
          </div>

          {!modify && (
            <div className="rounded-sm border border-line/20 p-3">
              <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-ink">
                <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
                Attach stop-loss &amp; target (auto-exit, one cancels the other)
              </label>
              {attach && (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="ot-sl" className={labelClass}>Stop-loss</label>
                    <input id="ot-sl" inputMode="decimal" value={slStr} onChange={(e) => setSlStr(e.target.value)} className={clsx(fieldClass, "mt-1.5 text-sell")} />
                  </div>
                  <div>
                    <label htmlFor="ot-tgt" className={labelClass}>Target</label>
                    <input id="ot-tgt" inputMode="decimal" value={tgtStr} onChange={(e) => setTgtStr(e.target.value)} className={clsx(fieldClass, "mt-1.5 text-buy")} />
                  </div>
                </div>
              )}
            </div>
          )}

          <dl className="space-y-1.5 rounded-sm bg-panel2 px-3 py-3 font-mono text-[12px]">
            <div className="flex justify-between"><dt className="text-dim">Order value</dt><dd className="tnum text-ink">{inr(validQty ? ref * qty : 0)}</dd></div>
            <div className="flex justify-between"><dt className="text-dim">{closing ? "Margin (closing — none needed)" : "Margin required"}</dt><dd className="tnum text-ink">{inr(marginRequired)}</dd></div>
            <div className="flex justify-between"><dt className="text-dim">Available funds</dt><dd className="tnum text-ink">{inr(Math.max(0, available))}</dd></div>
            <div className="flex justify-between"><dt className="text-dim">Est. charges (approx.)</dt><dd className="tnum text-ink">{inr(estCharges)}</dd></div>
          </dl>

          {error && (
            <div role="alert" className="rounded-sm border border-sell/40 bg-sell/10 px-3 py-2.5 text-[12.5px] text-sell">
              {error}
            </div>
          )}

          <button
            onClick={submit}
            className={clsx(
              "w-full rounded-sm py-3 font-mono text-[13px] uppercase tracking-widest transition",
              modify ? "bg-buy text-void hover:opacity-90" : buy ? "bg-buy text-void hover:opacity-90" : "bg-sell text-white hover:opacity-90"
            )}
          >
            {modify ? "Modify order" : `${side} ${validQty ? qty : ""} ${target.symbol}`}
          </button>
        </div>
      </div>
    </div>
  );
}
