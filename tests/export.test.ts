import { describe, it, expect } from "vitest";
import { buildCSV, buildExcelBlob, neutralizeFormula } from "@/lib/exportResults";
import { makeCandles, makeStock } from "./helpers";
import type { ScanResult } from "@/types";

const row = (over: Partial<ScanResult> = {}): ScanResult => ({
  stock: makeStock(makeCandles(10), { name: "Acme, Inc." }),
  signal: "BUY", entry: 100, stopLoss: 98, target: 103, riskReward: "1 : 1.7", confidence: 80,
  strategyUsed: "RSI + MACD", reason: "[UPTREND] RSI 31 — oversold", entryTiming: "now", exitTiming: "later",
  timeframe: "Swing", time: "10:00:00", ...over,
});

describe("neutralizeFormula", () => {
  it.each(["=SUM(A1)", "+1+1", "-2+3", "@cmd", "\tx", "\rx"])("prefixes %j", (v) => {
    expect(neutralizeFormula(v)).toBe(`'${v}`);
  });
  it("leaves normal text and real numbers alone", () => {
    expect(neutralizeFormula("RELIANCE")).toBe("RELIANCE");
    expect(neutralizeFormula(-5.2)).toBe(-5.2);
  });
});

describe("buildCSV", () => {
  it("quotes commas/quotes/newlines and neutralises formulas", () => {
    const csv = buildCSV([row({ reason: 'He said "hi"\nbye', entryTiming: "=HYPERLINK(\"x\")" })]);
    const [header, body] = [csv.split("\r\n")[0], csv.slice(csv.indexOf("\r\n") + 2)];
    expect(header.startsWith("Stock Name,Symbol")).toBe(true);
    expect(body).toContain('"Acme, Inc."');
    expect(body).toContain('"He said ""hi""\nbye"');
    expect(body).toContain("'=HYPERLINK");
  });
  it("keeps negative numbers numeric (no apostrophe)", () => {
    expect(buildCSV([row({ historicalEdge: { occurrences: 3, hitRate: 40, avgReturnPct: -0.5, horizonCandles: 30 } })])).toContain(",-0.5,");
  });
});

describe("buildExcelBlob", () => {
  it("produces a valid xlsx (zip) container", async () => {
    const blob = await buildExcelBlob([row(), row({ signal: "SELL" })]);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]); // "PK"
    expect(blob.size).toBeGreaterThan(1000);
  });
});
