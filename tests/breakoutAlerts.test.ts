import { describe, it, expect } from "vitest";
import { diffAlerts, ALERT_COOLDOWN_MS, RadarItem, alertMessage } from "@/lib/breakout/alerts";
import type { BreakoutStatus } from "@/lib/breakout/analyze";

const item = (symbol: string, status: BreakoutStatus, extra: Partial<RadarItem> = {}): RadarItem => ({
  symbol, name: symbol + " Ltd", status, direction: 1, level: 100, price: 99.5, changePct: 0.4, score: 70, distancePct: 0.5,
  plan: { side: "BUY", entry: 100.1, stopLoss: 98, target: 104, riskReward: 1.9 }, summary: "tight coil under 100.00", ...extra,
});
const base = (over = {}) => ({ granularity: "1h" as const, items: [], evaluated: [], memory: {}, alertTimes: {}, now: 1_000_000, seeded: true, ...over });

describe("diffAlerts", () => {
  it("raises an alert when a stock enters Pre-Breakout", () => {
    const r = diffAlerts(base({ items: [item("TCS", "PRE_BREAKOUT")], evaluated: ["TCS", "INFY"] }));
    expect(r.alerts).toHaveLength(1);
    expect(r.alerts[0]).toMatchObject({ symbol: "TCS", status: "PRE_BREAKOUT", read: false, granularity: "1h" });
    expect(r.alerts[0].message).toMatch(/getting ready to break out/);
    expect(r.memory["1h:TCS"]).toBe("PRE_BREAKOUT");
    expect(r.memory["1h:INFY"]).toBeNull();
  });

  it("does not repeat an alert while the stock stays in the same category", () => {
    const first = diffAlerts(base({ items: [item("TCS", "PRE_BREAKOUT")], evaluated: ["TCS"] }));
    const second = diffAlerts(base({ items: [item("TCS", "PRE_BREAKOUT")], evaluated: ["TCS"], memory: first.memory, alertTimes: first.alertTimes, now: 2_000_000 }));
    expect(second.alerts).toHaveLength(0);
  });

  it("alerts again on each transition: Pre-Breakout -> Confirmed -> Failed", () => {
    let memory = {}, alertTimes = {};
    const steps: BreakoutStatus[] = ["PRE_BREAKOUT", "BREAKOUT_CONFIRMED", "BREAKOUT_FAILED"];
    const got: string[] = [];
    steps.forEach((s, i) => {
      const r = diffAlerts(base({ items: [item("TCS", s)], evaluated: ["TCS"], memory, alertTimes, now: 1_000_000 + i * 60_000 }));
      memory = r.memory; alertTimes = r.alertTimes;
      got.push(...r.alerts.map((a) => a.status));
    });
    expect(got).toEqual(steps);
  });

  it("the first evaluation only seeds: no alerts for things that were already true", () => {
    const r = diffAlerts(base({ seeded: false, items: [item("TCS", "PRE_BREAKOUT"), item("INFY", "BREAKOUT_CONFIRMED")], evaluated: ["TCS", "INFY"] }));
    expect(r.alerts).toHaveLength(0);
    expect(r.memory).toMatchObject({ "1h:TCS": "PRE_BREAKOUT", "1h:INFY": "BREAKOUT_CONFIRMED" });
  });

  it("a stock flickering in and out of Pre-Breakout is alerted only once per cooldown window", () => {
    let memory = {}, alertTimes = {};
    const run = (present: boolean, now: number) => {
      const r = diffAlerts(base({ items: present ? [item("TCS", "PRE_BREAKOUT")] : [], evaluated: ["TCS"], memory, alertTimes, now }));
      memory = r.memory; alertTimes = r.alertTimes;
      return r.alerts.length;
    };
    expect(run(true, 1_000)).toBe(1);
    expect(run(false, 2_000)).toBe(0);
    expect(run(true, 3_000)).toBe(0); // re-entered 2s later: suppressed
    expect(run(false, 4_000)).toBe(0);
    expect(run(true, 1_000 + ALERT_COOLDOWN_MS + 1)).toBe(1); // after the cooldown it counts again
  });

  it("keeps separate memory per timeframe", () => {
    const hourly = diffAlerts(base({ items: [item("TCS", "PRE_BREAKOUT")], evaluated: ["TCS"] }));
    const fiveMin = diffAlerts(base({ granularity: "5m", items: [item("TCS", "PRE_BREAKOUT")], evaluated: ["TCS"], memory: hourly.memory, alertTimes: hourly.alertTimes }));
    expect(fiveMin.alerts).toHaveLength(1);
    expect(fiveMin.alerts[0].granularity).toBe("5m");
  });

  it("orders a round's alerts: confirmed first, then pre-breakout by score, then failed", () => {
    const r = diffAlerts(base({
      items: [item("A", "BREAKOUT_FAILED"), item("B", "PRE_BREAKOUT", { score: 60 }), item("C", "BREAKOUT_CONFIRMED"), item("D", "PRE_BREAKOUT", { score: 80 })],
      evaluated: ["A", "B", "C", "D"],
    }));
    expect(r.alerts.map((a) => a.symbol)).toEqual(["C", "D", "B", "A"]);
  });

  it("does not mutate its inputs", () => {
    const memory = { "1h:TCS": null as BreakoutStatusOrNull }, alertTimes = {};
    const frozen = JSON.stringify({ memory, alertTimes });
    diffAlerts(base({ items: [item("TCS", "PRE_BREAKOUT")], evaluated: ["TCS"], memory, alertTimes }));
    expect(JSON.stringify({ memory, alertTimes })).toBe(frozen);
  });

  it("writes readable messages for each category and direction", () => {
    expect(alertMessage(item("X", "BREAKOUT_CONFIRMED"))).toMatch(/broke above resistance 100\.00 with confirmation/);
    expect(alertMessage(item("X", "BREAKOUT_CONFIRMED", { direction: -1 }))).toMatch(/broke below support/);
    expect(alertMessage(item("X", "BREAKOUT_FAILED"))).toMatch(/failed to hold/);
    expect(alertMessage(item("X", "PRE_BREAKOUT", { direction: -1 }))).toMatch(/break down/);
  });
});
type BreakoutStatusOrNull = BreakoutStatus | null;
