import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import type { RadarItem } from "@/lib/breakout/alerts";
import type { BreakoutStatus } from "@/lib/breakout/analyze";

const item = (symbol: string, status: BreakoutStatus, score = 70): RadarItem => ({
  symbol, name: symbol, status, direction: 1, level: 100, price: 99.5, changePct: 0.2, score, distancePct: 0.5,
  plan: { side: "BUY", entry: 100.1, stopLoss: 98, target: 104, riskReward: 1.9 }, summary: "coil",
});

let storage: Map<string, string>;
let notified: { title: string; body?: string }[];

async function freshStore() {
  vi.resetModules();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  });
  const { breakoutStore } = await import("@/lib/breakout/alertsStore");
  breakoutStore.init();
  return breakoutStore;
}

beforeEach(() => {
  storage = new Map();
  notified = [];
  class FakeNotification {
    static permission: NotificationPermission = "granted";
    static requestPermission = async () => FakeNotification.permission;
    constructor(title: string, opts?: { body?: string }) {
      notified.push({ title, body: opts?.body });
    }
  }
  vi.stubGlobal("Notification", FakeNotification);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("breakout alert store", () => {
  it("the first scan seeds the radar without raising alerts", async () => {
    const s = await freshStore();
    s.ingest("1h", [item("TCS", "PRE_BREAKOUT")], ["TCS", "INFY"], 1000);
    const snap = s.getSnapshot();
    expect(snap.radar.map((r) => r.symbol)).toEqual(["TCS"]);
    expect(snap.alerts).toHaveLength(0);
    expect(snap.unread).toBe(0);
  });

  it("later transitions raise alerts, count as unread, and are announced as fresh", async () => {
    const s = await freshStore();
    s.ingest("1h", [], ["TCS", "INFY"], 1000); // seed: nothing
    s.ingest("1h", [item("TCS", "PRE_BREAKOUT")], ["TCS", "INFY"], 2000);
    const snap = s.getSnapshot();
    expect(snap.alerts).toHaveLength(1);
    expect(snap.fresh.map((a) => a.symbol)).toEqual(["TCS"]);
    expect(snap.unread).toBe(1);
    s.ingest("1h", [item("TCS", "PRE_BREAKOUT")], ["TCS", "INFY"], 3000); // unchanged
    expect(s.getSnapshot().alerts).toHaveLength(1);
    expect(s.getSnapshot().fresh).toHaveLength(0);
  });

  it("orders the radar: pre-breakout first, then confirmed, then failed; best score first", async () => {
    const s = await freshStore();
    s.ingest("1h", [item("F", "BREAKOUT_FAILED"), item("C", "BREAKOUT_CONFIRMED"), item("P1", "PRE_BREAKOUT", 60), item("P2", "PRE_BREAKOUT", 80)], ["F", "C", "P1", "P2"], 1000);
    expect(s.getSnapshot().radar.map((r) => r.symbol)).toEqual(["P2", "P1", "C", "F"]);
  });

  it("mark read / clear work and persist", async () => {
    const s = await freshStore();
    s.ingest("1h", [], ["TCS"], 1000);
    s.ingest("1h", [item("TCS", "PRE_BREAKOUT")], ["TCS"], 2000);
    s.markAllRead();
    expect(s.getSnapshot().unread).toBe(0);
    expect(s.getSnapshot().alerts).toHaveLength(1);
    s.clearAlerts();
    expect(s.getSnapshot().alerts).toHaveLength(0);
  });

  it("survives a reload: alerts are kept and nothing is re-alerted", async () => {
    let s = await freshStore();
    s.ingest("1h", [], ["TCS"], 1000);
    s.ingest("1h", [item("TCS", "PRE_BREAKOUT")], ["TCS"], 2000);
    expect(s.getSnapshot().alerts).toHaveLength(1);

    s = await freshStore(); // "reload": new module instance, same storage
    expect(s.getSnapshot().alerts).toHaveLength(1);
    s.ingest("1h", [item("TCS", "PRE_BREAKOUT")], ["TCS"], 3000);
    expect(s.getSnapshot().alerts).toHaveLength(1); // still just the one
    expect(s.getSnapshot().fresh).toHaveLength(0);
  });

  it("caps stored alerts", async () => {
    const s = await freshStore();
    const syms = Array.from({ length: 150 }, (_, i) => `S${i}`);
    s.ingest("1h", [], syms, 1000);
    s.ingest("1h", syms.map((x) => item(x, "PRE_BREAKOUT")), syms, 2000);
    expect(s.getSnapshot().alerts.length).toBe(100);
  });

  it("desktop notifications: only when enabled and permitted, at most 3 per scan", async () => {
    const s = await freshStore();
    const syms = ["A", "B", "C", "D", "E"];
    s.ingest("1h", [], syms, 1000);
    s.ingest("1h", syms.map((x) => item(x, "PRE_BREAKOUT")), syms, 2000);
    expect(notified).toHaveLength(0); // not enabled yet

    s.ingest("1h", [], syms, 3000);
    expect(await s.setNotifications(true)).toBe("granted");
    s.ingest("1h", syms.map((x) => item(x, "PRE_BREAKOUT")), syms, 3000 + 5 * 3600 * 1000); // past the cooldown
    expect(notified).toHaveLength(3);
    expect(notified[0].title).toMatch(/Pre-Breakout: /);
  });

  it("is safe when notifications are unsupported or denied", async () => {
    vi.stubGlobal("Notification", undefined);
    const s = await freshStore();
    expect(s.getSnapshot().permission).toBe("unsupported");
    expect(await s.setNotifications(true)).toBe("unsupported");
    expect(s.getSnapshot().notifications).toBe(false);
  });

  it("can be switched off, and the choice persists", async () => {
    let s = await freshStore();
    s.setEnabled(false);
    s = await freshStore();
    expect(s.getSnapshot().enabled).toBe(false);
  });

  it("ignores corrupted storage", async () => {
    storage.set("quantedge-breakout-v1", "{not json");
    const s = await freshStore();
    expect(s.getSnapshot().alerts).toEqual([]);
    expect(s.getSnapshot().enabled).toBe(true);
  });
});
