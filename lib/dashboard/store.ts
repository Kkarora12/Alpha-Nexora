import type { ChartInterval } from "@/lib/chart/intervals";
import type { ChartType, OverlayToggles } from "@/components/charts/LiveChart";

// The chart dashboard's workspace: which charts are open and how each is set up. Persisted in
// localStorage so your layout is still there next time. Up to MAX_PANELS charts at once.

export const MAX_PANELS = 6;

export type PanelConfig = {
  id: string;
  symbol: string;
  name: string;
  interval: ChartInterval;
  type: ChartType;
  overlays: OverlayToggles;
  /** draw Entry / Stop-loss / Target on the chart */
  showPlan: boolean;
};

export type DashboardSnapshot = { panels: PanelConfig[]; focusId: string | null };

const KEY = "quantedge-dashboard-v1";
const INTERVALS: ChartInterval[] = ["5m", "15m", "1h", "1D"];
export const DEFAULT_OVERLAYS: OverlayToggles = { ema20: true, ema50: false, vwap: false, bollinger: false, volume: true };

const EMPTY: DashboardSnapshot = { panels: [], focusId: null };
let snapshot: DashboardSnapshot = EMPTY;
let loaded = false;
let counter = 0;
const listeners = new Set<() => void>();

function emit(next: DashboardSnapshot) {
  snapshot = next;
  try {
    localStorage.setItem(KEY, JSON.stringify({ panels: next.panels }));
  } catch {
    // storage unavailable: layout just won't persist
  }
  listeners.forEach((l) => l());
}

function sanitize(raw: unknown): PanelConfig[] {
  if (!Array.isArray(raw)) return [];
  const out: PanelConfig[] = [];
  for (const p of raw) {
    if (typeof p !== "object" || p === null) continue;
    const x = p as Partial<PanelConfig>;
    if (typeof x.symbol !== "string" || !/^[A-Za-z0-9&_-]{1,30}$/.test(x.symbol)) continue;
    out.push({
      id: typeof x.id === "string" ? x.id : `p${++counter}`,
      symbol: x.symbol.toUpperCase(),
      name: typeof x.name === "string" ? x.name : x.symbol,
      interval: INTERVALS.includes(x.interval as ChartInterval) ? (x.interval as ChartInterval) : "15m",
      type: x.type === "line" ? "line" : "candles",
      overlays: { ...DEFAULT_OVERLAYS, ...(typeof x.overlays === "object" && x.overlays ? x.overlays : {}) },
      showPlan: x.showPlan !== false,
    });
    if (out.length >= MAX_PANELS) break;
  }
  return out;
}

export const dashboardStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  getSnapshot: () => snapshot,
  getServerSnapshot: () => EMPTY,

  init() {
    if (loaded) return;
    loaded = true;
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
      const panels = sanitize(raw?.panels);
      if (panels.length) snapshot = { panels, focusId: null };
    } catch {
      // ignore corrupted storage
    }
    listeners.forEach((l) => l());
  },

  /** Open a chart for a stock. If it is already open, just focus it; if the workspace is full the oldest chart makes room. */
  add(symbol: string, name: string): string {
    const sym = symbol.toUpperCase();
    const existing = snapshot.panels.find((p) => p.symbol === sym);
    if (existing) {
      emit({ ...snapshot, focusId: existing.id });
      return existing.id;
    }
    const panel: PanelConfig = { id: `p${Date.now().toString(36)}${++counter}`, symbol: sym, name, interval: "15m", type: "candles", overlays: { ...DEFAULT_OVERLAYS }, showPlan: true };
    const panels = [...snapshot.panels, panel].slice(-MAX_PANELS);
    emit({ panels, focusId: panel.id });
    return panel.id;
  },

  /** Show exactly this one chart (replacing whatever was open). Used by every "Chart" button so charts don't pile up; extra charts can still be added from inside the dashboard. */
  openOnly(symbol: string, name: string): string {
    const sym = symbol.toUpperCase();
    const existing = snapshot.panels.find((p) => p.symbol === sym);
    const panel: PanelConfig = existing ?? { id: `p${Date.now().toString(36)}${++counter}`, symbol: sym, name, interval: "15m", type: "candles", overlays: { ...DEFAULT_OVERLAYS }, showPlan: true };
    emit({ panels: [panel], focusId: panel.id });
    return panel.id;
  },

  remove(id: string) {
    emit({ panels: snapshot.panels.filter((p) => p.id !== id), focusId: snapshot.focusId === id ? null : snapshot.focusId });
  },

  update(id: string, patch: Partial<Omit<PanelConfig, "id" | "symbol" | "name">>) {
    emit({ ...snapshot, panels: snapshot.panels.map((p) => (p.id === id ? { ...p, ...patch } : p)) });
  },

  clear() {
    emit({ panels: [], focusId: null });
  },

  clearFocus() {
    if (snapshot.focusId) snapshot = { ...snapshot, focusId: null };
  },
};
