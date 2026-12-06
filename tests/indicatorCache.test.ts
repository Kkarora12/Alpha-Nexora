import { describe, it, expect } from "vitest";
import { sma, ema, rsi, macd, bollinger, vwap, supertrend, atr, adx, rateOfChange } from "@/lib/indicators";
import {
  prefixOf, closesOf, smaSeries, emaSeries, rsiSeries, macdSeries, bollingerSeries,
  vwapSeries, supertrendUpSeries, atrSeries, adxSeries, rocSeries,
} from "@/lib/indicatorCache";
import { makeCandles } from "./helpers";

const last = <T extends ArrayLike<number>>(a: T) => a[a.length - 1];
const same = (a: number, b: number) => (Number.isNaN(a) && Number.isNaN(b)) || a === b;

// The performance refactor rests on one property: the cached value at the end of a
// prefix must equal a from-scratch computation on that prefix, exactly.
describe("indicator cache == per-prefix recompute (bit-for-bit)", () => {
  const base = makeCandles(420);
  const lens = [35, 36, 50, 120, 199, 200, 201, 333, 420];

  it.each(lens)("prefix length %i", (len) => {
    const fresh = base.slice(0, len);
    const view = prefixOf(base, len);
    const closes = fresh.map((c) => c.close);
    expect(view.length).toBe(len);

    expect(same(last(smaSeries(view, 50)), last(sma(closes, 50)))).toBe(true);
    expect(same(last(emaSeries(view, 21)), last(ema(closes, 21)))).toBe(true);
    expect(same(last(rsiSeries(view)), last(rsi(closes)))).toBe(true);
    expect(same(last(rocSeries(view, 30)), last(rateOfChange(closes, 30)))).toBe(true);
    expect(same(last(atrSeries(view)), last(atr(fresh)))).toBe(true);
    expect(same(last(vwapSeries(view)), last(vwap(fresh)))).toBe(true);
    expect(same(last(adxSeries(view).adx), last(adx(fresh).adx))).toBe(true);

    const m = macd(closes), mc = macdSeries(view);
    expect(same(last(mc.macdLine), last(m.macdLine))).toBe(true);
    expect(same(last(mc.signalLine), last(m.signalLine))).toBe(true);

    const b = bollinger(closes), bc = bollingerSeries(view);
    expect(same(last(bc.upper), last(b.upper))).toBe(true);
    expect(same(last(bc.lower), last(b.lower))).toBe(true);

    const st = supertrend(fresh);
    expect(last(supertrendUpSeries(view))).toBe(st[st.length - 1] === "UP" ? 1 : 0);
    expect(last(closesOf(view))).toBe(closes[closes.length - 1]);
  });

  it("a prefix of a prefix resolves to the original series", () => {
    const p1 = prefixOf(base, 300);
    const p2 = prefixOf(p1, 150);
    expect(p2.length).toBe(150);
    expect(same(last(rsiSeries(p2)), last(rsi(base.slice(0, 150).map((c) => c.close))))).toBe(true);
  });
});
