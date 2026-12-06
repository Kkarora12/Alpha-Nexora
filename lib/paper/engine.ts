import { computeCharges } from "./charges";
import { Order, OrderInput, PaperState, PaperSummary, Position, Product, Side } from "./types";

// ---------------------------------------------------------------------------
// Paper-trading engine -- pure functions over PaperState.
//
// Every function takes the current state and returns a NEW state (the input is
// never mutated), so it is trivially testable and safe to use from React.
// "Prices" are a symbol -> last traded price map supplied by the caller.
//
// Model (deliberately close to how an Indian discount broker behaves):
//  * MIS (intraday) trades need 20% margin (5x leverage) and may be shorted.
//  * CNC (delivery) trades need 100% funds and cannot be shorted.
//  * MARKET fills at LTP; LIMIT fills at the limit or better; SL / SL-M rest
//    until their trigger is hit (TRIGGER_PENDING) and then behave as LIMIT /
//    MARKET.
//  * Prices are checked against LTP only (no intrabar high/low), so fills are
//    approximate -- good for practice, not a guarantee of live fills.
//  * Charges (brokerage, STT, exchange, SEBI, stamp, GST) are deducted per fill.
// ---------------------------------------------------------------------------

export const MARGIN_RATE: Record<Product, number> = { MIS: 0.2, CNC: 1 };
export const TICK_SIZE = 0.05;
export const PRICE_BAND = 0.2; // reject limit/trigger prices >20% away from LTP (approximate circuit limit)
export const MAX_QTY = 100_000;
export const DEFAULT_CAPITAL = 1_000_000;

const EPS = 1e-6;
const round2 = (n: number) => Math.round(n * 100) / 100;
const isTick = (p: number) => Math.abs(p / TICK_SIZE - Math.round(p / TICK_SIZE)) < EPS;
const isOpenStatus = (o: Order) => o.status === "OPEN" || o.status === "TRIGGER_PENDING";

export function createInitialState(startingCapital = DEFAULT_CAPITAL): PaperState {
  return {
    version: 1,
    startingCapital,
    cash: startingCapital,
    orders: [],
    trades: [],
    positions: [],
    settings: { enforceMarketHours: false },
    counter: 0,
    tradeSeq: 0,
  };
}

// ---- market hours (NSE, IST) ----------------------------------------------

function istMinutes(now: number) {
  const d = new Date(now + 5.5 * 3600 * 1000);
  return { day: d.getUTCDay(), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/** NSE cash segment: Mon-Fri 09:15-15:30 IST. (Exchange holidays are not modelled.) */
export function isMarketOpen(now: number): boolean {
  const { day, minutes } = istMinutes(now);
  return day >= 1 && day <= 5 && minutes >= 9 * 60 + 15 && minutes < 15 * 60 + 30;
}

const AUTO_SQUARE_OFF_MINUTES = 15 * 60 + 20;

// ---- helpers ----------------------------------------------------------------

function findPosition(state: PaperState, symbol: string, product: Product): Position | undefined {
  return state.positions.find((p) => p.symbol === symbol && p.product === product);
}

/** How much of an order OPENS (or adds to) exposure, as opposed to closing an opposite position. */
export function openingQty(positionQty: number, side: Side, qty: number): number {
  const signed = side === "BUY" ? qty : -qty;
  if (positionQty === 0 || Math.sign(positionQty) === Math.sign(signed)) return qty;
  return Math.max(0, qty - Math.abs(positionQty));
}

function referencePrice(order: Pick<OrderInput, "type" | "price" | "trigger">, ltp: number): number {
  if (order.type === "MARKET") return ltp;
  return order.price ?? order.trigger ?? ltp;
}

function blockedByOrders(state: PaperState, prices: Record<string, number>, excludeId?: string): number {
  let total = 0;
  for (const o of state.orders) {
    if (!isOpenStatus(o) || o.isExit || o.id === excludeId) continue;
    const pos = findPosition(state, o.symbol, o.product);
    const opening = openingQty(pos?.qty ?? 0, o.side, o.qty);
    total += opening * referencePrice(o, prices[o.symbol] ?? 0) * MARGIN_RATE[o.product];
  }
  return total;
}

function positionMargin(state: PaperState): number {
  return state.positions.reduce((sum, p) => sum + Math.abs(p.qty) * p.avgPrice * MARGIN_RATE[p.product], 0);
}

function unrealizedPnl(state: PaperState, prices: Record<string, number>): number {
  return state.positions.reduce((sum, p) => (p.qty === 0 ? sum : sum + p.qty * ((prices[p.symbol] ?? p.avgPrice) - p.avgPrice)), 0);
}

/** Funds a NEW order could use. Unrealised losses reduce it; unrealised profits are not spendable. */
export function availableFunds(state: PaperState, prices: Record<string, number>, excludeOrderId?: string): number {
  return state.cash - positionMargin(state) - blockedByOrders(state, prices, excludeOrderId) + Math.min(0, unrealizedPnl(state, prices));
}

export function summarize(state: PaperState, prices: Record<string, number>): PaperSummary {
  const unrealized = unrealizedPnl(state, prices);
  const charges = state.positions.reduce((s, p) => s + p.charges, 0);
  const realizedGross = state.positions.reduce((s, p) => s + p.realized, 0);
  const equity = state.cash + unrealized;
  return {
    startingCapital: state.startingCapital,
    cash: state.cash,
    positionMargin: positionMargin(state),
    blockedByOrders: blockedByOrders(state, prices),
    available: availableFunds(state, prices),
    unrealized,
    realizedNet: realizedGross - charges,
    charges,
    equity,
    totalPnl: equity - state.startingCapital,
  };
}

// ---- validation -------------------------------------------------------------

export function validateOrder(
  state: PaperState,
  input: OrderInput,
  ltp: number,
  prices: Record<string, number>,
  now: number,
  excludeOrderId?: string
): string | null {
  const { type, side, product, qty } = input;

  if (!Number.isInteger(qty) || qty < 1) return "Quantity must be a whole number of at least 1.";
  if (qty > MAX_QTY) return `Quantity cannot exceed ${MAX_QTY.toLocaleString("en-IN")}.`;
  if (!(ltp > 0)) return "No price is available for this stock right now. Try again in a moment.";
  if (state.settings.enforceMarketHours && !isMarketOpen(now)) {
    return "The market is closed (NSE: Mon–Fri, 9:15–15:30 IST). Turn off “Enforce market hours” under Funds to practise anytime.";
  }

  const needsPrice = type === "LIMIT" || type === "SL";
  const needsTrigger = type === "SL" || type === "SL_M";
  const checkPrice = (label: string, p: number | undefined): string | null => {
    if (p === undefined || !Number.isFinite(p) || p <= 0) return `Enter a valid ${label}.`;
    if (!isTick(p)) return `${label[0].toUpperCase()}${label.slice(1)} must be a multiple of ₹${TICK_SIZE.toFixed(2)}.`;
    if (Math.abs(p - ltp) / ltp > PRICE_BAND) return `${label[0].toUpperCase()}${label.slice(1)} is more than ${PRICE_BAND * 100}% away from the last price (circuit limit).`;
    return null;
  };

  if (needsPrice) {
    const e = checkPrice("limit price", input.price);
    if (e) return e;
  }
  if (needsTrigger) {
    const e = checkPrice("trigger price", input.trigger);
    if (e) return e;
    if (side === "BUY" && (input.trigger as number) <= ltp) return "For a BUY stop-loss order the trigger price must be above the last price.";
    if (side === "SELL" && (input.trigger as number) >= ltp) return "For a SELL stop-loss order the trigger price must be below the last price.";
    if (type === "SL") {
      if (side === "BUY" && (input.price as number) < (input.trigger as number)) return "For a BUY SL order the limit price must be at or above the trigger price.";
      if (side === "SELL" && (input.price as number) > (input.trigger as number)) return "For a SELL SL order the limit price must be at or below the trigger price.";
    }
  }

  const pos = findPosition(state, input.symbol, product);
  const posQty = pos?.qty ?? 0;

  if (product === "CNC" && side === "SELL") {
    const pendingSells = state.orders
      .filter((o) => isOpenStatus(o) && o.id !== excludeOrderId && o.symbol === input.symbol && o.product === "CNC" && o.side === "SELL")
      .reduce((s, o) => s + o.qty, 0);
    if (posQty - pendingSells < qty) {
      return `You can only sell shares you hold (delivery). Holdings: ${Math.max(0, posQty)}${pendingSells ? `, ${pendingSells} already in pending sell orders` : ""}. Use Intraday (MIS) to short.`;
    }
  }

  const opening = openingQty(posQty, side, qty);

  if (input.bracket) {
    if (opening !== qty) return "Stop-loss/target can only be attached to an order that opens a new position.";
    if (product === "CNC" && side === "SELL") return "Delivery sells cannot have an attached stop-loss/target.";
    const { stopLoss, target } = input.bracket;
    for (const [label, p] of [["stop-loss", stopLoss], ["target", target]] as const) {
      const e = checkPrice(label, p);
      if (e) return e;
    }
    const ref = referencePrice(input, ltp);
    if (side === "BUY" && !(stopLoss < ref && ref < target)) return "For a BUY, the stop-loss must be below the entry price and the target above it.";
    if (side === "SELL" && !(target < ref && ref < stopLoss)) return "For a SELL, the target must be below the entry price and the stop-loss above it.";
  }

  if (opening > 0) {
    const required = opening * referencePrice(input, ltp) * MARGIN_RATE[product];
    const available = availableFunds(state, prices, excludeOrderId);
    if (required > available + EPS) {
      return `Insufficient funds: this order needs ₹${round2(required).toLocaleString("en-IN")} but only ₹${round2(Math.max(0, available)).toLocaleString("en-IN")} is available.`;
    }
  }
  return null;
}

// ---- matching / fills -------------------------------------------------------

// Set whenever order processing actually changes something, so processOrders can hand
// back the ORIGINAL state object when a price tick was a no-op (JS is single-threaded,
// so a module-level flag is safe here). Callers rely on this to avoid needless saves/syncs.
let dirty = false;

function cancel(order: Order, message: string, now: number) {
  dirty = true;
  order.status = "CANCELLED";
  order.message = message;
  order.updatedAt = now;
}

function reject(order: Order, message: string, now: number) {
  dirty = true;
  order.status = "REJECTED";
  order.message = message;
  order.updatedAt = now;
}

function cleanupExitOrders(s: PaperState, symbol: string, product: Product, now: number) {
  const pos = findPosition(s, symbol, product);
  for (const o of s.orders) {
    if (!isOpenStatus(o) || !o.isExit || o.symbol !== symbol || o.product !== product) continue;
    const supported = o.side === "SELL" ? (pos?.qty ?? 0) > 0 : (pos?.qty ?? 0) < 0;
    if (!supported) cancel(o, "Cancelled: no open position to exit", now);
  }
}

function executeFill(s: PaperState, order: Order, price: number, prices: Record<string, number>, now: number) {
  let pos = findPosition(s, order.symbol, order.product);
  let qty = order.qty;

  if (order.isExit) {
    const open = Math.abs(pos?.qty ?? 0);
    qty = Math.min(qty, open);
    if (qty < 1) return cancel(order, "Cancelled: no open position to exit", now);
    order.qty = qty;
  }

  const opening = openingQty(pos?.qty ?? 0, order.side, qty);
  if (order.product === "CNC" && order.side === "SELL" && (pos?.qty ?? 0) < qty) {
    return reject(order, "Rejected: insufficient holdings at execution", now);
  }
  if (opening > 0 && !order.isExit) {
    const need = opening * price * MARGIN_RATE[order.product];
    if (need > availableFunds(s, prices, order.id) + EPS) return reject(order, "Rejected: insufficient funds at execution", now);
  }

  if (!pos) {
    pos = { symbol: order.symbol, name: order.name, product: order.product, qty: 0, avgPrice: 0, realized: 0, charges: 0 };
    s.positions.push(pos);
  }

  const signed = order.side === "BUY" ? qty : -qty;
  if (pos.qty === 0 || Math.sign(pos.qty) === Math.sign(signed)) {
    pos.avgPrice = round2((Math.abs(pos.qty) * pos.avgPrice + qty * price) / (Math.abs(pos.qty) + qty));
    pos.qty += signed;
  } else {
    const closing = Math.min(qty, Math.abs(pos.qty));
    const pnl = (pos.qty > 0 ? price - pos.avgPrice : pos.avgPrice - price) * closing;
    pos.realized = round2(pos.realized + pnl);
    s.cash = round2(s.cash + pnl);
    const remaining = qty - closing;
    if (remaining > 0) {
      pos.qty = Math.sign(signed) * remaining; // flipped through zero
      pos.avgPrice = price;
    } else {
      pos.qty += signed;
    }
  }

  const charges = computeCharges(order.product, order.side, price * qty).total;
  pos.charges = round2(pos.charges + charges);
  s.cash = round2(s.cash - charges);

  s.tradeSeq += 1;
  s.trades.push({
    id: `TR-${s.tradeSeq}`,
    orderId: order.id,
    symbol: order.symbol,
    name: order.name,
    side: order.side,
    qty,
    price: round2(price),
    product: order.product,
    charges,
    time: now,
  });

  dirty = true;
  order.status = "COMPLETE";
  order.filledPrice = round2(price);
  order.message = undefined;
  order.updatedAt = now;

  if (order.ocoGroup) {
    for (const o of s.orders) {
      if (o !== order && o.ocoGroup === order.ocoGroup && isOpenStatus(o)) cancel(o, "Cancelled: the other exit leg executed", now);
    }
  }

  if (order.bracket) {
    const group = `OCO-${order.id}`;
    const exitSide: Side = order.side === "BUY" ? "SELL" : "BUY";
    const base = { symbol: order.symbol, name: order.name, side: exitSide, product: order.product, qty, validity: "DAY" as const, parentId: order.id, ocoGroup: group, isExit: true, placedAt: now, updatedAt: now };
    s.counter += 1;
    s.orders.push({ ...base, id: `PT-${s.counter}`, type: "SL_M", trigger: order.bracket.stopLoss, status: "TRIGGER_PENDING", tag: "Stop-loss" });
    s.counter += 1;
    s.orders.push({ ...base, id: `PT-${s.counter}`, type: "LIMIT", price: order.bracket.target, status: "OPEN", tag: "Target" });
    order.bracket = undefined;
  }

  cleanupExitOrders(s, order.symbol, order.product, now);
}

function processOne(s: PaperState, order: Order, prices: Record<string, number>, now: number) {
  if (!isOpenStatus(order)) return;
  const ltp = prices[order.symbol];
  if (!(ltp > 0)) return;

  if (order.isExit) {
    const pos = findPosition(s, order.symbol, order.product);
    const supported = order.side === "SELL" ? (pos?.qty ?? 0) > 0 : (pos?.qty ?? 0) < 0;
    if (!supported) return cancel(order, "Cancelled: no open position to exit", now);
  }

  const buy = order.side === "BUY";
  const limitFill = (limit: number): number | null => (buy ? (ltp <= limit ? Math.min(ltp, limit) : null) : ltp >= limit ? Math.max(ltp, limit) : null);

  let fill: number | null = null;
  if (order.type === "MARKET") {
    fill = ltp;
  } else if (order.type === "LIMIT") {
    fill = limitFill(order.price as number);
  } else {
    if (!order.triggered) {
      const hit = buy ? ltp >= (order.trigger as number) : ltp <= (order.trigger as number);
      if (hit) {
        dirty = true;
        order.triggered = true;
        order.status = "OPEN";
        order.message = "Trigger price hit";
        order.updatedAt = now;
      }
    }
    if (order.triggered) fill = order.type === "SL_M" ? ltp : limitFill(order.price as number);
  }

  if (fill !== null) executeFill(s, order, fill, prices, now);
}

/** Evaluate every working order against the latest prices. Call on each price update. */
export function processOrders(state: PaperState, prices: Record<string, number>, now: number): PaperState {
  const enforce = state.settings.enforceMarketHours;
  if (enforce && !isMarketOpen(now)) return state; // orders simply wait for the open
  const s = structuredClone(state);
  dirty = false;

  if (enforce && istMinutes(now).minutes >= AUTO_SQUARE_OFF_MINUTES) {
    for (const o of s.orders) if (isOpenStatus(o) && o.product === "MIS") cancel(o, "Cancelled: intraday auto square-off (15:20 IST)", now);
    for (const p of [...s.positions]) {
      if (p.product !== "MIS" || p.qty === 0) continue;
      s.counter += 1;
      const o: Order = {
        id: `PT-${s.counter}`, symbol: p.symbol, name: p.name, side: p.qty > 0 ? "SELL" : "BUY", type: "MARKET", product: "MIS",
        qty: Math.abs(p.qty), validity: "DAY", status: "OPEN", placedAt: now, updatedAt: now, isExit: true, tag: "Auto square-off",
      };
      s.orders.push(o);
      processOne(s, o, prices, now);
    }
    return dirty ? s : state;
  }

  for (const order of [...s.orders]) processOne(s, order, prices, now);
  return dirty ? s : state; // unchanged state => same reference
}

// ---- user actions -----------------------------------------------------------

export type PlaceResult = { state: PaperState; order: Order; error?: string };

export function placeOrder(state: PaperState, input: OrderInput, ltp: number, now: number, prices: Record<string, number>): PlaceResult {
  const s = structuredClone(state);
  const px = { ...prices, [input.symbol]: ltp };
  const error = validateOrder(s, input, ltp, px, now);

  s.counter += 1;
  const order: Order = {
    ...input,
    validity: input.validity ?? "DAY",
    id: `PT-${s.counter}`,
    status: input.type === "SL" || input.type === "SL_M" ? "TRIGGER_PENDING" : "OPEN",
    placedAt: now,
    updatedAt: now,
  };
  s.orders.push(order);

  if (error) {
    reject(order, error, now);
    return { state: s, order, error };
  }

  processOne(s, order, px, now);
  if (order.validity === "IOC" && isOpenStatus(order)) cancel(order, "IOC order could not be filled immediately", now);
  return { state: s, order };
}

export function cancelOrder(state: PaperState, id: string, now: number): PaperState {
  const s = structuredClone(state);
  const o = s.orders.find((x) => x.id === id);
  if (o && isOpenStatus(o)) cancel(o, "Cancelled by you", now);
  return s;
}

export function cancelAllOpen(state: PaperState, now: number): PaperState {
  const s = structuredClone(state);
  for (const o of s.orders) if (isOpenStatus(o)) cancel(o, "Cancelled by you", now);
  return s;
}

export type ModifyPatch = { qty?: number; price?: number; trigger?: number };

export function modifyOrder(state: PaperState, id: string, patch: ModifyPatch, ltp: number, now: number, prices: Record<string, number>): { state: PaperState; error?: string } {
  const existing = state.orders.find((o) => o.id === id);
  if (!existing || !isOpenStatus(existing)) return { state, error: "Only open orders can be modified." };

  const px = { ...prices, [existing.symbol]: ltp };
  const merged: OrderInput = { ...existing, qty: patch.qty ?? existing.qty, price: patch.price ?? existing.price, trigger: patch.trigger ?? existing.trigger, bracket: undefined };
  // an exit order's quantity/side semantics differ, so only validate fields that changed shape
  const error = existing.isExit ? null : validateOrder(state, merged, ltp, px, now, id);
  if (error) return { state, error };

  const s = structuredClone(state);
  const o = s.orders.find((x) => x.id === id) as Order;
  o.qty = merged.qty;
  o.price = merged.price;
  o.trigger = merged.trigger;
  o.updatedAt = now;
  if (o.type === "SL" || o.type === "SL_M") {
    o.triggered = false; // a modified trigger re-arms
    o.status = "TRIGGER_PENDING";
  }
  processOne(s, o, px, now);
  return { state: s };
}

export function squareOffPosition(state: PaperState, symbol: string, product: Product, ltp: number, now: number, prices: Record<string, number>): PlaceResult | null {
  const pos = findPosition(state, symbol, product);
  if (!pos || pos.qty === 0) return null;
  // cancel any resting exit legs first so they don't fight the square-off
  const s0 = structuredClone(state);
  for (const o of s0.orders) if (isOpenStatus(o) && o.isExit && o.symbol === symbol && o.product === product) cancel(o, "Cancelled: position squared off", now);
  return placeOrder(
    s0,
    { symbol, name: pos.name, side: pos.qty > 0 ? "SELL" : "BUY", type: "MARKET", product, qty: Math.abs(pos.qty), tag: "Square off" },
    ltp,
    now,
    prices
  );
}

export function squareOffAll(state: PaperState, prices: Record<string, number>, now: number): PaperState {
  let s = state;
  for (const p of state.positions) {
    if (p.qty === 0) continue;
    const ltp = prices[p.symbol];
    if (!(ltp > 0)) continue;
    const r = squareOffPosition(s, p.symbol, p.product, ltp, now, prices);
    if (r) s = r.state;
  }
  return s;
}

export function resetAccount(startingCapital = DEFAULT_CAPITAL, settings?: PaperState["settings"]): PaperState {
  const s = createInitialState(startingCapital);
  if (settings) s.settings = { ...settings };
  return s;
}
