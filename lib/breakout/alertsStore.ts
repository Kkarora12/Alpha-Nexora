import type { Granularity } from "@/lib/granularity";
import { BreakoutStatus } from "./analyze";
import { AlertTimes, BreakoutAlert, MAX_ALERTS, RadarItem, StatusMemory, alertTitle, diffAlerts } from "./alerts";

// ---------------------------------------------------------------------------
// Client store for breakout alerts, used with useSyncExternalStore. Persisted in
// localStorage (alerts, what we last saw per stock, and your on/off settings) so a
// reload neither loses your alerts nor re-alerts on things you've already seen.
// ---------------------------------------------------------------------------

export type NotificationPermissionState = NotificationPermission | "unsupported";

export type AlertsSnapshot = {
  loaded: boolean;
  /** run the background breakout scan at all */
  enabled: boolean;
  /** also show browser/desktop notifications */
  notifications: boolean;
  permission: NotificationPermissionState;
  granularity: Granularity | null;
  radar: RadarItem[];
  alerts: BreakoutAlert[];
  /** alerts raised by the most recent scan (drives the toast) */
  fresh: BreakoutAlert[];
  lastRun: number | null;
  unread: number;
};

const STORAGE_KEY = "quantedge-breakout-v1";

const SERVER: AlertsSnapshot = {
  loaded: false, enabled: true, notifications: false, permission: "unsupported", granularity: null,
  radar: [], alerts: [], fresh: [], lastRun: null, unread: 0,
};

let snapshot: AlertsSnapshot = SERVER;
let memory: StatusMemory = {};
let alertTimes: AlertTimes = {};
let seeded: Partial<Record<Granularity, boolean>> = {};
const listeners = new Set<() => void>();

function emit(next: Partial<AlertsSnapshot>) {
  const merged = { ...snapshot, ...next };
  merged.unread = merged.alerts.filter((a) => !a.read).length;
  snapshot = merged;
  listeners.forEach((l) => l());
}

function persist() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ enabled: snapshot.enabled, notifications: snapshot.notifications, alerts: snapshot.alerts, memory, alertTimes, seeded })
    );
  } catch {
    // storage full / blocked: alerts just won't survive a reload
  }
}

const permissionNow = (): NotificationPermissionState => (typeof Notification === "undefined" ? "unsupported" : Notification.permission);
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);

const ORDER: Record<BreakoutStatus, number> = { PRE_BREAKOUT: 0, BREAKOUT_CONFIRMED: 1, BREAKOUT_FAILED: 2 };

export const breakoutStore = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  getSnapshot: () => snapshot,
  getServerSnapshot: () => SERVER,

  init() {
    if (snapshot.loaded) return;
    let enabled = true;
    let notifications = false;
    let alerts: BreakoutAlert[] = [];
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
      if (isObj(raw)) {
        if (typeof raw.enabled === "boolean") enabled = raw.enabled;
        if (typeof raw.notifications === "boolean") notifications = raw.notifications;
        if (Array.isArray(raw.alerts)) alerts = (raw.alerts as BreakoutAlert[]).filter((a) => isObj(a) && typeof a.symbol === "string" && typeof a.at === "number").slice(0, MAX_ALERTS);
        if (isObj(raw.memory)) memory = raw.memory as StatusMemory;
        if (isObj(raw.alertTimes)) alertTimes = raw.alertTimes as AlertTimes;
        if (isObj(raw.seeded)) seeded = raw.seeded as typeof seeded;
      }
    } catch {
      // corrupted storage: start fresh
    }
    const permission = permissionNow();
    emit({ loaded: true, enabled, notifications: notifications && permission === "granted", permission, alerts });
  },

  /** Feed in the latest breakout picture for a timeframe. */
  ingest(granularity: Granularity, items: RadarItem[], evaluated: string[], now: number) {
    const result = diffAlerts({ granularity, items, evaluated, memory, alertTimes, now, seeded: Boolean(seeded[granularity]) });
    memory = result.memory;
    alertTimes = result.alertTimes;
    seeded = { ...seeded, [granularity]: true };
    const radar = [...items].sort((a, b) => ORDER[a.status] - ORDER[b.status] || b.score - a.score);
    const alerts = [...result.alerts, ...snapshot.alerts].slice(0, MAX_ALERTS);
    emit({ granularity, radar, alerts, fresh: result.alerts, lastRun: now });
    persist();

    if (snapshot.notifications && snapshot.permission === "granted" && result.alerts.length > 0) {
      for (const a of result.alerts.slice(0, 3)) {
        try {
          new Notification(alertTitle(a), { body: a.message, tag: a.id });
        } catch {
          // some browsers (e.g. mobile) only allow notifications via a service worker
        }
      }
    }
  },

  setEnabled(enabled: boolean) {
    emit({ enabled });
    persist();
  },

  /** Must be called from a user gesture (a click) so the browser will show its permission prompt. */
  async setNotifications(on: boolean): Promise<NotificationPermissionState> {
    if (!on) {
      emit({ notifications: false });
      persist();
      return permissionNow();
    }
    if (typeof Notification === "undefined") return "unsupported";
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    emit({ notifications: permission === "granted", permission });
    persist();
    return permission;
  },

  markAllRead() {
    emit({ alerts: snapshot.alerts.map((a) => (a.read ? a : { ...a, read: true })) });
    persist();
  },
  markRead(id: string) {
    emit({ alerts: snapshot.alerts.map((a) => (a.id === id ? { ...a, read: true } : a)) });
    persist();
  },
  clearAlerts() {
    emit({ alerts: [], fresh: [] });
    persist();
  },
  dismissFresh() {
    if (snapshot.fresh.length) emit({ fresh: [] });
  },
};
