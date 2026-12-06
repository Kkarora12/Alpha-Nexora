import { describe, it, expect } from "vitest";
import {
  createInitialState, placeOrder, processOrders, cancelOrder, cancelAllOpen, modifyOrder,
  squareOffPosition, squareOffAll, summarize, availableFunds, openingQty, isMarketOpen, resetAccount,
} from "@/lib/paper/engine";
import { computeCharges } from "@/lib/paper/charges";
import type { OrderInput, PaperState } from "@/lib/paper/types";

const MON_10AM_IST = Date.UTC(2026, 10, 23, 4, 30); // Mon 23 Nov 2026 10:00 IST
const SAT_10AM_IST = Date.UTC(2026, 10, 21, 4, 30);
const MON_1525_IST = Date.UTC(2026, 10, 23, 9, 55);
const NOW = MON_10AM_IST;

const base = (o: Partial<OrderInput> = {}): OrderInput => ({
  symbol: "RELIANCE", name: "Reliance", side: "BUY", type: "MARKET", product: "MIS", qty: 10, ...o,
});

/** place an order and return the resulting state (+ order) */
function place(state: PaperState, input: OrderInput, ltp: number, prices: Record<string, number> = {}) {
  return placeOrder(state, input, ltp, NOW, { ...prices, [input.symbol]: ltp });
}
const tick = (state: PaperState, ltp: number, symbol = "RELIANCE") => processOrders(state, { [symbol]: ltp }, NOW);
const pos = (s: PaperState, product: "MIS" | "CNC" = "MIS", symbol = "RELIANCE") => s.positions.find((p) => p.symbol === symbol && p.product === product);

describe("charges", () => {
  it("intraday: brokerage capped at ₹20, STT only on sell", () => {
    const buy = computeCharges("MIS", "BUY", 1_000_000);
    const sell = computeCharges("MIS", "SELL", 1_000_000);
    expect(buy.brokerage).toBe(20);
    expect(buy.stt).toBe(0);
    expect(sell.stt).toBe(250);
    expect(buy.stamp).toBe(30);
    expect(sell.stamp).toBe(0);
  });
  it("delivery: zero brokerage, STT on both sides", () => {
    const c = computeCharges("CNC", "BUY", 100_000);
    expect(c.brokerage).toBe(0);
    expect(c.stt).toBe(100);
    expect(c.total).toBeGreaterThan(100);
  });
  it("brokerage is 0.03% when that is below ₹20", () => {
    expect(computeCharges("MIS", "BUY", 10_000).brokerage).toBe(3);
  });
});

describe("market hours", () => {
  it("open on weekday session, closed at night and on weekends", () => {
    expect(isMarketOpen(MON_10AM_IST)).toBe(true);
    expect(isMarketOpen(SAT_10AM_IST)).toBe(false);
    expect(isMarketOpen(Date.UTC(2026, 10, 23, 3, 0))).toBe(false); // 08:30 IST
    expect(isMarketOpen(Date.UTC(2026, 10, 23, 10, 0))).toBe(false); // 15:30 IST (closed at the bell)
  });
  it("orders are rejected when closed IF enforcement is on; allowed otherwise", () => {
    const off = createInitialState();
    expect(placeOrder(off, base(), 100, SAT_10AM_IST, { RELIANCE: 100 }).error).toBeUndefined();
    const on = { ...createInitialState(), settings: { enforceMarketHours: true } };
    const r = placeOrder(on, base(), 100, SAT_10AM_IST, { RELIANCE: 100 });
    expect(r.error).toMatch(/market is closed/i);
    expect(r.order.status).toBe("REJECTED");
  });
  it("auto square-off closes MIS positions at 15:20 IST when enforced", () => {
    let s: PaperState = { ...createInitialState(), settings: { enforceMarketHours: true } };
    s = placeOrder(s, base({ qty: 5 }), 100, NOW, { RELIANCE: 100 }).state;
    expect(pos(s)!.qty).toBe(5);
    s = processOrders(s, { RELIANCE: 101 }, MON_1525_IST);
    expect(pos(s)!.qty).toBe(0);
    expect(s.orders.at(-1)!.tag).toBe("Auto square-off");
  });
});

describe("processOrders change detection", () => {
  it("returns the SAME state object when a price tick changes nothing", () => {
    const s = place(createInitialState(), base({ type: "LIMIT", price: 90 }), 100).state;
    expect(tick(s, 99)).toBe(s);
    expect(tick(s, 95)).toBe(s);
  });
  it("returns a new state only when something actually happened", () => {
    const s = place(createInitialState(), base({ type: "SL_M", trigger: 105 }), 100).state;
    expect(tick(s, 103)).toBe(s);
    const hit = tick(s, 106);
    expect(hit).not.toBe(s);
    expect(hit.orders[0].status).toBe("COMPLETE");
  });
});

describe("market orders, positions and P&L", () => {
  it("fills a BUY at LTP, creates a long position, charges deducted from cash", () => {
    const r = place(createInitialState(), base({ qty: 10 }), 1000);
    expect(r.error).toBeUndefined();
    expect(r.order.status).toBe("COMPLETE");
    expect(r.order.filledPrice).toBe(1000);
    expect(pos(r.state)).toMatchObject({ qty: 10, avgPrice: 1000 });
    const charges = computeCharges("MIS", "BUY", 10_000).total;
    expect(r.state.cash).toBeCloseTo(1_000_000 - charges, 2);
    expect(r.state.trades).toHaveLength(1);
  });

  it("round trip realises P&L net of charges", () => {
    let s = place(createInitialState(), base({ qty: 100 }), 100).state;
    s = place(s, base({ side: "SELL", qty: 100 }), 110).state;
    expect(pos(s)!.qty).toBe(0);
    expect(pos(s)!.realized).toBe(1000);
    const sm = summarize(s, { RELIANCE: 110 });
    const charges = computeCharges("MIS", "BUY", 10_000).total + computeCharges("MIS", "SELL", 11_000).total;
    expect(sm.realizedNet).toBeCloseTo(1000 - charges, 2);
    expect(sm.totalPnl).toBeCloseTo(1000 - charges, 2);
    expect(sm.positionMargin).toBe(0);
  });

  it("averages the entry price when adding to a position", () => {
    let s = place(createInitialState(), base({ qty: 10 }), 100).state;
    s = place(s, base({ qty: 30 }), 120).state;
    expect(pos(s)).toMatchObject({ qty: 40, avgPrice: 115 });
  });

  it("partial close keeps the average and realises only the closed part", () => {
    let s = place(createInitialState(), base({ qty: 10 }), 100).state;
    s = place(s, base({ side: "SELL", qty: 4 }), 110).state;
    expect(pos(s)).toMatchObject({ qty: 6, avgPrice: 100, realized: 40 });
  });

  it("MIS can be shorted, and covering realises the gain", () => {
    let s = place(createInitialState(), base({ side: "SELL", qty: 10 }), 100).state;
    expect(pos(s)!.qty).toBe(-10);
    s = place(s, base({ side: "BUY", qty: 10 }), 90).state;
    expect(pos(s)).toMatchObject({ qty: 0, realized: 100 });
  });

  it("an oversized opposite order flips through zero", () => {
    let s = place(createInitialState(), base({ qty: 10 }), 100).state;
    s = place(s, base({ side: "SELL", qty: 15 }), 110).state;
    expect(pos(s)).toMatchObject({ qty: -5, avgPrice: 110, realized: 100 });
  });

  it("does not mutate the state it was given", () => {
    const s0 = createInitialState();
    const frozen = JSON.stringify(s0);
    place(s0, base(), 100);
    expect(JSON.stringify(s0)).toBe(frozen);
  });
});

describe("margin and funds", () => {
  it("MIS needs 20% margin; CNC needs 100%", () => {
    const s = createInitialState(100_000);
    // ₹5,00,000 of exposure = ₹1,00,000 margin (exactly affordable), but a bit more is not
    expect(place(s, base({ qty: 5000 }), 100).error).toBeUndefined();
    expect(place(s, base({ qty: 5100 }), 100).error).toMatch(/insufficient funds/i);
    expect(place(s, base({ qty: 1000, product: "CNC" }), 100).error).toBeUndefined();
    expect(place(s, base({ qty: 1001, product: "CNC" }), 100).error).toMatch(/insufficient funds/i);
  });

  it("blocks margin for open positions, shrinking available funds", () => {
    const s = place(createInitialState(100_000), base({ qty: 1000 }), 100).state; // ₹20k margin
    expect(availableFunds(s, { RELIANCE: 100 })).toBeLessThan(80_100);
    expect(summarize(s, { RELIANCE: 100 }).positionMargin).toBe(20_000);
  });

  it("unrealised losses reduce available funds, unrealised profits do not add to it", () => {
    const s = place(createInitialState(100_000), base({ qty: 100 }), 100).state;
    const flat = availableFunds(s, { RELIANCE: 100 });
    expect(availableFunds(s, { RELIANCE: 120 })).toBeCloseTo(flat, 6);
    expect(availableFunds(s, { RELIANCE: 80 })).toBeCloseTo(flat - 2000, 6);
  });

  it("pending orders also block margin (no over-committing)", () => {
    let s = createInitialState(10_000);
    s = place(s, base({ type: "LIMIT", price: 100, qty: 500 }), 105).state; // needs ₹10k margin
    const r = place(s, base({ type: "LIMIT", price: 100, qty: 100 }), 105);
    expect(r.error).toMatch(/insufficient funds/i);
  });

  it("a closing order needs no margin", () => {
    const s = place(createInitialState(20_000), base({ qty: 1000 }), 100).state; // uses all margin
    const r = place(s, base({ side: "SELL", qty: 1000 }), 100);
    expect(r.error).toBeUndefined();
  });

  it("openingQty splits closing vs opening quantity", () => {
    expect(openingQty(0, "BUY", 10)).toBe(10);
    expect(openingQty(10, "BUY", 5)).toBe(5);
    expect(openingQty(10, "SELL", 4)).toBe(0);
    expect(openingQty(10, "SELL", 15)).toBe(5);
    expect(openingQty(-10, "BUY", 12)).toBe(2);
  });
});

describe("delivery (CNC)", () => {
  it("cannot sell shares you do not hold", () => {
    const r = place(createInitialState(), base({ product: "CNC", side: "SELL" }), 100);
    expect(r.error).toMatch(/only sell shares you hold/i);
  });
  it("can sell what you hold, but not more", () => {
    let s = place(createInitialState(), base({ product: "CNC", qty: 10 }), 100).state;
    expect(place(s, base({ product: "CNC", side: "SELL", qty: 11 }), 100).error).toBeTruthy();
    s = place(s, base({ product: "CNC", side: "SELL", qty: 10 }), 100).state;
    expect(pos(s, "CNC")!.qty).toBe(0);
  });
  it("MIS and CNC positions in the same stock are independent", () => {
    let s = place(createInitialState(), base({ product: "CNC", qty: 10 }), 100).state;
    s = place(s, base({ product: "MIS", side: "SELL", qty: 5 }), 100).state;
    expect(pos(s, "CNC")!.qty).toBe(10);
    expect(pos(s, "MIS")!.qty).toBe(-5);
  });
  it("pending delivery sells count against holdings", () => {
    let s = place(createInitialState(), base({ product: "CNC", qty: 10 }), 100).state;
    s = place(s, base({ product: "CNC", side: "SELL", type: "LIMIT", price: 120, qty: 8 }), 100).state;
    expect(place(s, base({ product: "CNC", side: "SELL", qty: 5 }), 100).error).toMatch(/pending sell/i);
  });
});

describe("limit orders", () => {
  it("BUY limit rests until price falls to it, then fills at that price or better", () => {
    let r = place(createInitialState(), base({ type: "LIMIT", price: 95 }), 100);
    expect(r.order.status).toBe("OPEN");
    let s = tick(r.state, 97);
    expect(s.orders[0].status).toBe("OPEN");
    s = tick(s, 95);
    expect(s.orders[0]).toMatchObject({ status: "COMPLETE", filledPrice: 95 });
    r = place(createInitialState(), base({ type: "LIMIT", price: 95 }), 100);
    s = tick(r.state, 92); // gapped through the limit -> price improvement
    expect(s.orders[0].filledPrice).toBe(92);
  });
  it("a marketable BUY limit fills immediately at the better (market) price", () => {
    const r = place(createInitialState(), base({ type: "LIMIT", price: 105 }), 100);
    expect(r.order).toMatchObject({ status: "COMPLETE", filledPrice: 100 });
  });
  it("SELL limit rests above the market and fills when reached", () => {
    let s = place(createInitialState(), base({ side: "SELL", type: "LIMIT", price: 110 }), 100).state;
    expect(s.orders[0].status).toBe("OPEN");
    s = tick(s, 111);
    expect(s.orders[0]).toMatchObject({ status: "COMPLETE", filledPrice: 111 });
  });
  it("rejects prices off the 5-paise tick and outside the ±20% band", () => {
    expect(place(createInitialState(), base({ type: "LIMIT", price: 99.03 }), 100).error).toMatch(/multiple of ₹0\.05/);
    expect(place(createInitialState(), base({ type: "LIMIT", price: 130 }), 100).error).toMatch(/circuit limit/);
    expect(place(createInitialState(), base({ type: "LIMIT" }), 100).error).toMatch(/valid limit price/);
  });
  it("IOC that cannot fill is cancelled instead of resting", () => {
    const r = place(createInitialState(), base({ type: "LIMIT", price: 90, validity: "IOC" }), 100);
    expect(r.order.status).toBe("CANCELLED");
  });
  it("re-checks funds when a resting order finally fills", () => {
    let s = place(createInitialState(10_000), base({ type: "LIMIT", price: 90, qty: 100 }), 100).state; // 20% of 9,000
    // user spends the margin elsewhere
    s = placeOrder(s, base({ symbol: "TCS", name: "TCS", qty: 150 }), 50, NOW, { RELIANCE: 100, TCS: 50 }).state;
    s = processOrders(s, { RELIANCE: 90, TCS: 50 }, NOW);
    const o = s.orders.find((x) => x.symbol === "RELIANCE")!;
    expect(o.status === "COMPLETE" || o.status === "REJECTED").toBe(true);
    expect(availableFunds(s, { RELIANCE: 90, TCS: 50 })).toBeGreaterThanOrEqual(-1e-6);
  });
});

describe("stop-loss orders", () => {
  it("SL-M BUY waits for the trigger, then fills at market", () => {
    let s = place(createInitialState(), base({ type: "SL_M", trigger: 105 }), 100).state;
    expect(s.orders[0].status).toBe("TRIGGER_PENDING");
    s = tick(s, 104);
    expect(s.orders[0].status).toBe("TRIGGER_PENDING");
    s = tick(s, 106);
    expect(s.orders[0]).toMatchObject({ status: "COMPLETE", filledPrice: 106 });
  });
  it("SL (stop-limit) triggers but only fills inside its limit", () => {
    let s = place(createInitialState(), base({ type: "SL", trigger: 105, price: 106 }), 100).state;
    s = tick(s, 107); // gapped above the limit: triggered, not filled
    expect(s.orders[0].status).toBe("OPEN");
    expect(s.orders[0].triggered).toBe(true);
    s = tick(s, 105.5);
    expect(s.orders[0]).toMatchObject({ status: "COMPLETE", filledPrice: 105.5 });
  });
  it("enforces broker trigger rules relative to LTP", () => {
    expect(place(createInitialState(), base({ type: "SL_M", trigger: 99 }), 100).error).toMatch(/above the last price/);
    expect(place(createInitialState(), base({ side: "SELL", type: "SL_M", trigger: 101 }), 100).error).toMatch(/below the last price/);
    expect(place(createInitialState(), base({ type: "SL", trigger: 105, price: 104 }), 100).error).toMatch(/at or above the trigger/);
  });
});

describe("cancel and modify", () => {
  it("cancels an open order but not a completed one", () => {
    const r = place(createInitialState(), base({ type: "LIMIT", price: 90 }), 100);
    let s = cancelOrder(r.state, r.order.id, NOW);
    expect(s.orders[0].status).toBe("CANCELLED");
    const done = place(createInitialState(), base(), 100);
    s = cancelOrder(done.state, done.order.id, NOW);
    expect(s.orders[0].status).toBe("COMPLETE");
  });
  it("cancelAllOpen cancels only working orders", () => {
    let s = place(createInitialState(), base({ type: "LIMIT", price: 90 }), 100).state;
    s = place(s, base({ qty: 1 }), 100).state;
    s = cancelAllOpen(s, NOW);
    expect(s.orders.map((o) => o.status)).toEqual(["CANCELLED", "COMPLETE"]);
  });
  it("modifying a limit price can make it fill", () => {
    const r = place(createInitialState(), base({ type: "LIMIT", price: 90 }), 100);
    const m = modifyOrder(r.state, r.order.id, { price: 100 }, 100, NOW, { RELIANCE: 100 });
    expect(m.error).toBeUndefined();
    expect(m.state.orders[0].status).toBe("COMPLETE");
  });
  it("modify is validated like a new order", () => {
    const r = place(createInitialState(), base({ type: "LIMIT", price: 90 }), 100);
    expect(modifyOrder(r.state, r.order.id, { price: 90.01 }, 100, NOW, { RELIANCE: 100 }).error).toMatch(/multiple/);
    expect(modifyOrder(r.state, "nope", { price: 90 }, 100, NOW, {}).error).toMatch(/open orders/);
  });
});

describe("attached stop-loss & target (OCO)", () => {
  const entry = (state = createInitialState()) =>
    place(state, base({ qty: 10, bracket: { stopLoss: 95, target: 110 } }), 100);

  it("creates a stop-loss and a target leg once the entry fills", () => {
    const r = entry();
    const legs = r.state.orders.filter((o) => o.isExit);
    expect(legs).toHaveLength(2);
    expect(legs.map((l) => l.type).sort()).toEqual(["LIMIT", "SL_M"]);
    expect(legs.every((l) => l.side === "SELL" && l.qty === 10)).toBe(true);
  });
  it("target hit: position closes, stop-loss leg is cancelled", () => {
    const s = tick(entry().state, 110);
    expect(pos(s)!.qty).toBe(0);
    expect(s.orders.filter((o) => o.isExit).map((o) => o.status).sort()).toEqual(["CANCELLED", "COMPLETE"]);
    expect(pos(s)!.realized).toBe(100);
  });
  it("stop-loss hit: position closes at a loss, target leg is cancelled", () => {
    const s = tick(entry().state, 94);
    expect(pos(s)!.qty).toBe(0);
    expect(pos(s)!.realized).toBe(-60);
    expect(s.orders.find((o) => o.tag === "Target")!.status).toBe("CANCELLED");
  });
  it("works for shorts (legs are BUYs)", () => {
    const r = place(createInitialState(), base({ side: "SELL", qty: 10, bracket: { stopLoss: 105, target: 90 } }), 100);
    const s = tick(r.state, 90);
    expect(pos(s)!.realized).toBe(100);
  });
  it("squaring off manually cancels the legs", () => {
    const r = entry();
    const sq = squareOffPosition(r.state, "RELIANCE", "MIS", 101, NOW, { RELIANCE: 101 })!;
    expect(pos(sq.state)!.qty).toBe(0);
    expect(sq.state.orders.filter((o) => o.isExit).every((o) => o.status === "CANCELLED")).toBe(true);
  });
  it("validates level ordering", () => {
    expect(place(createInitialState(), base({ bracket: { stopLoss: 105, target: 110 } }), 100).error).toMatch(/stop-loss must be below/);
    expect(place(createInitialState(), base({ bracket: { stopLoss: 95, target: 99 } }), 100).error).toMatch(/target above/);
    expect(place(createInitialState(), base({ side: "SELL", bracket: { stopLoss: 95, target: 90 } }), 100).error).toMatch(/stop-loss above/);
  });
  it("cannot be attached to an order that only closes", () => {
    const s = place(createInitialState(), base({ qty: 10 }), 100).state;
    const r = place(s, base({ side: "SELL", qty: 10, bracket: { stopLoss: 105, target: 90 } }), 100);
    expect(r.error).toMatch(/opens a new position/);
  });
});

describe("square off", () => {
  it("squareOffAll flattens every open position at the latest prices", () => {
    let s = place(createInitialState(), base({ qty: 10 }), 100).state;
    s = placeOrder(s, base({ symbol: "TCS", name: "TCS", side: "SELL", qty: 5 }), 50, NOW, { RELIANCE: 100, TCS: 50 }).state;
    s = squareOffAll(s, { RELIANCE: 101, TCS: 49 }, NOW);
    expect(s.positions.every((p) => p.qty === 0)).toBe(true);
  });
  it("returns null when there is nothing to square off", () => {
    expect(squareOffPosition(createInitialState(), "X", "MIS", 100, NOW, {})).toBeNull();
  });
});

describe("account", () => {
  it("equity = cash + unrealised, and resets cleanly", () => {
    const s = place(createInitialState(), base({ qty: 10 }), 100).state;
    const sm = summarize(s, { RELIANCE: 110 });
    expect(sm.unrealized).toBe(100);
    expect(sm.equity).toBeCloseTo(s.cash + 100, 6);
    const fresh = resetAccount(500_000, { enforceMarketHours: true });
    expect(fresh).toMatchObject({ cash: 500_000, startingCapital: 500_000, orders: [], positions: [], settings: { enforceMarketHours: true } });
  });
  it("rejects bad quantities", () => {
    for (const qty of [0, -1, 1.5, NaN, 100_001]) expect(place(createInitialState(), base({ qty }), 100).error).toBeTruthy();
  });
  it("numbers orders and trades independently (PT-1, PT-2... / TR-1, TR-2...)", () => {
    let s = place(createInitialState(), base({ qty: 1 }), 100).state;
    s = place(s, base({ qty: 1 }), 100).state;
    expect(s.orders.map((o) => o.id)).toEqual(["PT-1", "PT-2"]);
    expect(s.trades.map((t) => t.id)).toEqual(["TR-1", "TR-2"]);
  });

  it("keeps rejected orders in the order book with the reason", () => {
    const r = place(createInitialState(), base({ qty: 0 }), 100);
    expect(r.state.orders[0]).toMatchObject({ status: "REJECTED" });
    expect(r.state.orders[0].message).toBeTruthy();
  });
});
