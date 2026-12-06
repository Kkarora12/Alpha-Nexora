import {
  PlaceResult, ModifyPatch, cancelAllOpen, cancelOrder, createInitialState, modifyOrder, placeOrder,
  processOrders, resetAccount, squareOffAll, squareOffPosition, DEFAULT_CAPITAL,
} from "./engine";
import { AccountRepo, AccountSync, SyncIO, SyncStatus, Transform } from "./sync";
import { OrderInput, PaperState, Product } from "./types";

// ---------------------------------------------------------------------------
// Client-side store for the paper-trading account, consumed with
// useSyncExternalStore.
//
// Two modes:
//  * Signed out: the account lives in localStorage on this device only.
//  * Signed in (Supabase configured): the account is also synced to the cloud so
//    every device sees the same one. localStorage then acts as a fast cache.
//
// Every state change is applied locally and immediately (the UI never waits on
// the network), and is also recorded as a replayable transform for the sync layer
// (see sync.ts), which saves it in the background.
// ---------------------------------------------------------------------------

export type Mark = { ltp: number; changePct: number; at?: number }; // `at` = when this price was received (ms)
export type CloudStatus = "signed-out" | SyncStatus;
export type CloudInfo = {
  configured: boolean;
  email: string | null;
  status: CloudStatus;
  /** false while a signed-in account is still being loaded from the cloud */
  ready: boolean;
  message?: string; // offline / error detail
  notice?: string; // one-off info after signing in
};
export type PaperSnapshot = { state: PaperState; marks: Record<string, Mark>; loaded: boolean; cloud: CloudInfo };

// NEXT_PUBLIC_* values are inlined at build time, so these must be referenced literally.
export const CLOUD_CONFIGURED = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

const STORAGE_KEY = "quantedge-paper-v1";
const LAST_USER_KEY = "quantedge-paper-last-user";
const MAX_HISTORY = 500;
const POLL_MS = 10_000;

const SIGNED_OUT: CloudInfo = { configured: CLOUD_CONFIGURED, email: null, status: "signed-out", ready: true };
const SERVER_SNAPSHOT: PaperSnapshot = { state: createInitialState(), marks: {}, loaded: false, cloud: SIGNED_OUT };

let snapshot: PaperSnapshot = SERVER_SNAPSHOT;
const listeners = new Set<() => void>();

type User = { id: string; email: string | null };
let sync: AccountSync | null = null;
let activeUser: User | null = null;
let provisionalUser: User | null = null; // remembered from last visit, until the session is confirmed
let pollTimer: ReturnType<typeof setInterval> | null = null;

function emit(next: Partial<PaperSnapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((l) => l());
}
function setCloud(patch: Partial<CloudInfo>) {
  emit({ cloud: { ...snapshot.cloud, ...patch } });
}

const isOpen = (s: string) => s === "OPEN" || s === "TRIGGER_PENDING";

/** Keep the saved account bounded: drop the oldest finished orders / trades. */
function trim(state: PaperState): PaperState {
  const finished = state.orders.filter((o) => !isOpen(o.status));
  if (finished.length <= MAX_HISTORY && state.trades.length <= MAX_HISTORY) return state;
  const dropIds = new Set(finished.slice(0, Math.max(0, finished.length - MAX_HISTORY)).map((o) => o.id));
  return { ...state, orders: state.orders.filter((o) => !dropIds.has(o.id)), trades: state.trades.slice(-MAX_HISTORY) };
}

/** Validate untrusted JSON (localStorage or the cloud) into a PaperState, or null. */
export function normalizeState(raw: unknown): PaperState | null {
  const s = raw as PaperState;
  const nums = [s?.startingCapital, s?.cash, s?.counter];
  const ok =
    !!s && s.version === 1 && nums.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    Array.isArray(s.orders) && Array.isArray(s.trades) && Array.isArray(s.positions) &&
    typeof s.settings?.enforceMarketHours === "boolean";
  return ok ? { ...s, tradeSeq: typeof s.tradeSeq === "number" ? s.tradeSeq : s.trades.length } : null;
}

const userKey = (id: string) => `${STORAGE_KEY}:${id}`;
function currentKey() {
  const u = activeUser ?? provisionalUser;
  return u ? userKey(u.id) : STORAGE_KEY;
}

function loadLocal(key: string): PaperState | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? normalizeState(JSON.parse(raw)) : null;
  } catch {
    return null; // corrupted / blocked storage
  }
}

function persist(state: PaperState) {
  try {
    localStorage.setItem(currentKey(), JSON.stringify(state));
  } catch {
    // storage full / disabled: the account just won't survive a reload
  }
}

/** Apply a computed next state locally and queue the same change for cloud sync. */
function commit(state: PaperState, transform?: Transform) {
  const next = trim(state);
  persist(next);
  emit({ state: next });
  if (transform && sync) sync.record((s) => trim(transform(s)));
}

function prices(): Record<string, number> {
  return Object.fromEntries(Object.entries(snapshot.marks).map(([k, v]) => [k, v.ltp]));
}

const hasActivity = (s: PaperState) => s.orders.length > 0 || s.trades.length > 0;

// ---- cloud wiring -------------------------------------------------------------

const io: SyncIO = {
  getState: () => snapshot.state,
  setState: (state) => {
    persist(state);
    emit({ state });
  },
  onStatus: (status, message) => {
    const ready = snapshot.cloud.ready || status === "synced" || status === "offline" || status === "error";
    setCloud({ status, ready, message: status === "offline" || status === "error" ? message : undefined });
  },
  validate: normalizeState,
};

function onVisibility() {
  if (!sync) return;
  if (document.visibilityState === "visible") void sync.poll();
  else void sync.flush(); // best effort before the tab is backgrounded
}
const onOnline = () => void sync?.flush();
const onFocus = () => void sync?.poll();

function startPolling() {
  stopPolling();
  pollTimer = setInterval(() => {
    if (document.visibilityState === "visible") void sync?.poll();
  }, POLL_MS);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("online", onOnline);
  window.addEventListener("focus", onFocus);
}
function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  document.removeEventListener("visibilitychange", onVisibility);
  window.removeEventListener("online", onOnline);
  window.removeEventListener("focus", onFocus);
}

function rememberUser(user: User | null) {
  try {
    if (user) localStorage.setItem(LAST_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(LAST_USER_KEY);
  } catch {
    // ignore
  }
}

function readLastUser(): User | null {
  try {
    const raw = localStorage.getItem(LAST_USER_KEY);
    const u = raw ? JSON.parse(raw) : null;
    return u && typeof u.id === "string" ? { id: u.id, email: typeof u.email === "string" ? u.email : null } : null;
  } catch {
    return null;
  }
}

export const paperStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: () => snapshot,
  getServerSnapshot: () => SERVER_SNAPSHOT,

  /** Load the saved account (client only). Safe to call repeatedly. */
  init() {
    if (snapshot.loaded) return;
    // If someone was signed in last time, show THEIR cached account straight away rather than
    // flashing the signed-out one; the session check then confirms or reverts it.
    provisionalUser = CLOUD_CONFIGURED ? readLastUser() : null;
    const state = loadLocal(currentKey()) ?? createInitialState();
    emit({
      state,
      loaded: true,
      cloud: provisionalUser ? { ...SIGNED_OUT, email: provisionalUser.email, status: "syncing", ready: false } : SIGNED_OUT,
    });
  },

  /** A confirmed signed-in session: connect to the cloud account. */
  async attachCloud(repo: AccountRepo, user: User) {
    if (!CLOUD_CONFIGURED || activeUser?.id === user.id) return; // e.g. a token refresh
    if (sync) this.detachCloud(); // switching users

    activeUser = user;
    provisionalUser = null;
    rememberUser(user);

    const anonymous = loadLocal(STORAGE_KEY);
    const cached = loadLocal(userKey(user.id));
    const seed = cached ?? anonymous ?? createInitialState();
    const anonymousHadActivity = !cached && !!anonymous && hasActivity(anonymous);

    sync = new AccountSync(repo, {
      ...io,
      onConnected: (source) => {
        if (!anonymousHadActivity) return;
        setCloud({
          notice:
            source === "uploaded"
              ? "Signed in — the account from this device was uploaded to your cloud account."
              : "Signed in — loaded your cloud account. The account saved on this device is untouched and comes back when you sign out.",
        });
      },
    });
    emit({ state: seed, cloud: { configured: true, email: user.email, status: "syncing", ready: false } });
    startPolling();
    await sync.connect();
  },

  /** Signed out (or the remembered session turned out to be invalid): back to the on-device account. */
  detachCloud() {
    if (!sync && !activeUser && !provisionalUser) return;
    sync?.dispose();
    sync = null;
    stopPolling();
    activeUser = null;
    provisionalUser = null;
    rememberUser(null);
    emit({ state: loadLocal(STORAGE_KEY) ?? createInitialState(), cloud: SIGNED_OUT });
  },

  /** Pull in changes made on another device right now (also runs automatically every few seconds). */
  async refreshCloud() {
    await sync?.poll();
  },

  /** Save anything still pending (used right before signing out). */
  async flushCloud() {
    await sync?.flush();
  },

  /** Feed in fresh prices; resting orders are evaluated against them. */
  updateMarks(update: Record<string, Mark>) {
    const stamp = Date.now();
    const stamped = Object.fromEntries(Object.entries(update).map(([k, v]) => [k, { ...v, at: stamp }]));
    const marks = { ...snapshot.marks, ...stamped };
    const { state } = snapshot;
    const needsWork =
      state.orders.some((o) => isOpen(o.status)) ||
      (state.settings.enforceMarketHours && state.positions.some((p) => p.product === "MIS" && p.qty !== 0));
    if (!needsWork) return emit({ marks });

    const px = Object.fromEntries(Object.entries(marks).map(([k, v]) => [k, v.ltp]));
    const now = Date.now();
    const next = processOrders(state, px, now);
    snapshot = { ...snapshot, marks };
    // processOrders returns the SAME object when the tick changed nothing -> no save, no sync
    if (next !== state) commit(next, (s) => processOrders(s, px, now));
    else emit({});
  },

  place(input: OrderInput, ltp: number, changePct = 0): PlaceResult {
    snapshot = { ...snapshot, marks: { ...snapshot.marks, [input.symbol]: { ltp, changePct, at: Date.now() } } };
    const now = Date.now();
    const px = prices();
    const result = placeOrder(snapshot.state, input, ltp, now, px);
    // Orders that fail validation (bad quantity, not enough funds...) are reported back to the
    // ticket for correction instead of cluttering the order book.
    if (result.error) {
      emit({});
      return result;
    }
    commit(result.state, (s) => {
      const r = placeOrder(s, input, ltp, now, px);
      return r.error ? s : r.state; // if it no longer works on the latest account, drop it
    });
    return result;
  },

  cancel(id: string) {
    const order = snapshot.state.orders.find((o) => o.id === id);
    if (!order || !isOpen(order.status)) return;
    const now = Date.now();
    commit(cancelOrder(snapshot.state, id, now), (s) => cancelOrder(s, id, now));
  },

  cancelAll() {
    if (!snapshot.state.orders.some((o) => isOpen(o.status))) return;
    const now = Date.now();
    commit(cancelAllOpen(snapshot.state, now), (s) => cancelAllOpen(s, now));
  },

  modify(id: string, patch: ModifyPatch, ltp: number): string | undefined {
    const order = snapshot.state.orders.find((o) => o.id === id);
    const px = prices();
    const price = ltp || (order ? px[order.symbol] : 0);
    const now = Date.now();
    const r = modifyOrder(snapshot.state, id, patch, price, now, px);
    if (r.error) return r.error;
    commit(r.state, (s) => {
      const again = modifyOrder(s, id, patch, price, now, px);
      return again.error ? s : again.state;
    });
    return undefined;
  },

  squareOff(symbol: string, product: Product): PlaceResult | null {
    const ltp = snapshot.marks[symbol]?.ltp;
    if (!(ltp > 0)) return null;
    const now = Date.now();
    const px = prices();
    const r = squareOffPosition(snapshot.state, symbol, product, ltp, now, px);
    if (r && !r.error) {
      commit(r.state, (s) => {
        const again = squareOffPosition(s, symbol, product, ltp, now, px);
        return again && !again.error ? again.state : s;
      });
    }
    return r;
  },

  squareOffAll() {
    const now = Date.now();
    const px = prices();
    commit(squareOffAll(snapshot.state, px, now), (s) => squareOffAll(s, px, now));
  },

  setEnforceMarketHours(on: boolean) {
    const apply: Transform = (s) => ({ ...s, settings: { ...s.settings, enforceMarketHours: on } });
    commit(apply(snapshot.state), apply);
  },

  reset(capital = DEFAULT_CAPITAL) {
    const settings = snapshot.state.settings;
    const fresh = () => resetAccount(capital, settings);
    commit(fresh(), fresh);
  },
};
