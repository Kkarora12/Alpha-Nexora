import { describe, it, expect } from "vitest";
import { groupedVoteScore, atrBasedStops, marketRegime } from "@/lib/signalQuality";
import { makeCandles, makeStock } from "./helpers";

describe("groupedVoteScore", () => {
  it("gives the same answer regardless of indicator order", () => {
    const votes = [
      { key: "EMA_CROSS", vote: 1 },
      { key: "SMA_CROSS", vote: -1 }, // same TREND group, conflicting
      { key: "MACD", vote: 1 },
    ];
    const a = groupedVoteScore(votes, 2);
    const b = groupedVoteScore([...votes].reverse(), 2);
    const c = groupedVoteScore([votes[1], votes[0], votes[2]], 2);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });

  it("a tie inside a group cancels that group instead of letting the first vote win", () => {
    const r = groupedVoteScore([{ key: "EMA_CROSS", vote: 1 }, { key: "SMA_CROSS", vote: -1 }, { key: "MACD", vote: 1 }], 2);
    expect(r.direction).toBe(0); // only MOMENTUM remains -> 1 group < minGroups
  });

  it("requires distinct groups to agree", () => {
    expect(groupedVoteScore([{ key: "EMA_CROSS", vote: 1 }, { key: "SMA_CROSS", vote: 1 }], 2).direction).toBe(0);
    expect(groupedVoteScore([{ key: "EMA_CROSS", vote: 1 }, { key: "RSI", vote: 1 }], 2).direction).toBe(1);
    expect(groupedVoteScore([{ key: "EMA_CROSS", vote: -1 }, { key: "RSI", vote: -1 }], 2).direction).toBe(-1);
  });
});

describe("atrBasedStops", () => {
  it("never returns NaN, even with too little history for ATR", () => {
    const s = makeStock(makeCandles(5));
    const { stopLoss, target } = atrBasedStops(s, 1);
    expect(Number.isFinite(stopLoss)).toBe(true);
    expect(Number.isFinite(target)).toBe(true);
    expect(stopLoss).toBeLessThan(s.ltp);
    expect(target).toBeGreaterThan(s.ltp);
  });

  it("puts stop above and target below entry for shorts", () => {
    const s = makeStock(makeCandles(80));
    const { stopLoss, target } = atrBasedStops(s, -1);
    expect(stopLoss).toBeGreaterThan(s.ltp);
    expect(target).toBeLessThan(s.ltp);
  });
});

describe("marketRegime", () => {
  it("is SIDEWAYS with fewer than 50 candles", () => {
    expect(marketRegime(makeStock(makeCandles(20)))).toBe("SIDEWAYS");
  });
});
