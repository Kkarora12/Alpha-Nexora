import type { Granularity } from "@/lib/granularity";
import { BREAKOUT_LABELS, BreakoutPlan, BreakoutStatus } from "./analyze";

// ---------------------------------------------------------------------------
// Breakout alert logic (pure). Given the CURRENT breakout status of every stock
// and what we remembered from last time, decide which alerts to raise.
//
//  * An alert is raised when a stock ENTERS a category (nothing -> Pre-Breakout,
//    Pre-Breakout -> Confirmed, Confirmed -> Failed, ...), never merely because it is
//    still in one.
//  * The same stock + category is not alerted again within COOLDOWN, so a stock
//    flickering across a threshold doesn't spam.
//  * The very first evaluation only records the starting picture ("seeding"): you
//    see the current radar, but you are not flooded with alerts for things that
//    were already true before you started watching.
// ---------------------------------------------------------------------------

export type RadarItem = {
  symbol: string;
  name: string;
  status: BreakoutStatus;
  direction: 1 | -1;
  level: number;
  price: number;
  changePct: number;
  score: number;
  distancePct: number;
  plan: BreakoutPlan;
  summary: string;
  ageCandles?: number;
};

export type BreakoutAlert = {
  id: string;
  symbol: string;
  name: string;
  status: BreakoutStatus;
  direction: 1 | -1;
  level: number;
  price: number;
  score: number;
  plan: BreakoutPlan;
  message: string;
  at: number;
  read: boolean;
  granularity: Granularity;
};

/** key = `${granularity}:${symbol}` -> the status we last saw (null = none). */
export type StatusMemory = Record<string, BreakoutStatus | null>;
/** key = `${granularity}:${symbol}:${status}` -> when we last alerted. */
export type AlertTimes = Record<string, number>;

export const ALERT_COOLDOWN_MS = 4 * 60 * 60 * 1000;
export const MAX_ALERTS = 100;

export function alertMessage(item: RadarItem): string {
  const side = item.direction > 0 ? "resistance" : "support";
  switch (item.status) {
    case "PRE_BREAKOUT":
      return `${item.symbol} is getting ready to break ${item.direction > 0 ? "out" : "down"} — ${item.summary}`;
    case "BREAKOUT_CONFIRMED":
      return `${item.symbol} ${item.direction > 0 ? "broke above" : "broke below"} ${side} ${item.level.toFixed(2)} with confirmation — ${item.summary}`;
    case "BREAKOUT_FAILED":
      return `${item.symbol} failed to hold its break of ${item.level.toFixed(2)} — ${item.summary}`;
  }
}

export type DiffInput = {
  granularity: Granularity;
  items: RadarItem[];
  /** every symbol that was evaluated this round (so ones that dropped out of all categories are noticed) */
  evaluated: string[];
  memory: StatusMemory;
  alertTimes: AlertTimes;
  now: number;
  /** false on the first evaluation for this granularity: record state, raise nothing */
  seeded: boolean;
};

export type DiffResult = { alerts: BreakoutAlert[]; memory: StatusMemory; alertTimes: AlertTimes };

export function diffAlerts(input: DiffInput): DiffResult {
  const { granularity, items, evaluated, now, seeded } = input;
  const memory: StatusMemory = { ...input.memory };
  const alertTimes: AlertTimes = { ...input.alertTimes };
  const alerts: BreakoutAlert[] = [];
  const byKey = new Map(items.map((i) => [i.symbol, i]));

  for (const symbol of evaluated) {
    const key = `${granularity}:${symbol}`;
    const item = byKey.get(symbol);
    const current: BreakoutStatus | null = item?.status ?? null;
    const previous = memory[key] ?? null;
    memory[key] = current;
    if (!item || current === previous || !seeded) continue;

    const timeKey = `${key}:${current}`;
    const last = alertTimes[timeKey];
    if (last !== undefined && now - last < ALERT_COOLDOWN_MS) continue;
    alertTimes[timeKey] = now;
    alerts.push({
      id: `${now}-${symbol}-${current}`,
      symbol, name: item.name, status: current as BreakoutStatus, direction: item.direction, level: item.level,
      price: item.price, score: item.score, plan: item.plan, message: alertMessage(item), at: now, read: false, granularity,
    });
  }

  // most urgent / highest quality first within a single round
  const rank: Record<BreakoutStatus, number> = { BREAKOUT_CONFIRMED: 0, PRE_BREAKOUT: 1, BREAKOUT_FAILED: 2 };
  alerts.sort((a, b) => rank[a.status] - rank[b.status] || b.score - a.score);
  return { alerts, memory, alertTimes };
}

export const alertTitle = (a: Pick<BreakoutAlert, "status" | "symbol">) => `${BREAKOUT_LABELS[a.status]}: ${a.symbol}`;
