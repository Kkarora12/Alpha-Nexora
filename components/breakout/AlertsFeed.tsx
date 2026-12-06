"use client";

import { useState } from "react";
import clsx from "clsx";
import BreakoutBadge from "./BreakoutBadge";
import { breakoutStore } from "@/lib/breakout/alertsStore";
import { useBreakout } from "@/lib/breakout/useBreakout";

const time = (ts: number) => new Date(ts).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

/** Alert history plus the switches for background scanning and desktop notifications. */
export default function AlertsFeed({ onOpen }: { onOpen: (symbol: string, name: string) => void }) {
  const { alerts, enabled, notifications, permission, lastRun } = useBreakout();
  const [note, setNote] = useState<string | null>(null);

  async function toggleNotifications() {
    const result = await breakoutStore.setNotifications(!notifications);
    if (!notifications) {
      setNote(result === "granted" ? null : result === "denied" ? "Notifications are blocked in your browser settings for this site." : result === "unsupported" ? "This browser doesn't support desktop notifications." : "Permission wasn't granted.");
    } else setNote(null);
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5 rounded-sm border border-line/15 p-2.5 text-[12px]">
        <label className="flex cursor-pointer items-start gap-2 text-ink">
          <input type="checkbox" className="mt-0.5" checked={enabled} onChange={(e) => breakoutStore.setEnabled(e.target.checked)} />
          <span>Background breakout scan<span className="block text-[11px] text-dim">Checks every stock about every 30 s while this page is open, including when this tab is in the background{lastRun ? ` · last ${new Date(lastRun).toLocaleTimeString("en-IN", { hour12: false, timeZone: "Asia/Kolkata" })}` : ""}</span></span>
        </label>
        <label className={clsx("flex items-start gap-2", permission === "unsupported" ? "cursor-not-allowed opacity-50" : "cursor-pointer text-ink")}>
          <input type="checkbox" className="mt-0.5" disabled={permission === "unsupported"} checked={notifications} onChange={toggleNotifications} />
          <span>Desktop notifications<span className="block text-[11px] text-dim">A browser notification when a stock enters a new category (keep this tab open; background checks may be throttled by your browser)</span></span>
        </label>
        {note && <p role="alert" className="text-[11px] text-watch">{note}</p>}
      </div>

      <div className="flex items-center justify-between">
        <h3 className="font-mono text-[10px] uppercase tracking-widest text-dim">Alert history · {alerts.length}</h3>
        <span className="flex gap-2 text-[11px]">
          <button className="text-dim hover:text-ink disabled:opacity-40" disabled={!alerts.some((a) => !a.read)} onClick={() => breakoutStore.markAllRead()}>Mark all read</button>
          <button className="text-dim hover:text-sell disabled:opacity-40" disabled={alerts.length === 0} onClick={() => breakoutStore.clearAlerts()}>Clear</button>
        </span>
      </div>

      {alerts.length === 0 ? (
        <p className="px-2 py-5 text-center text-[12px] text-dim">No alerts yet. You&apos;ll be told when a stock starts coiling under resistance, breaks out with confirmation, or fails.</p>
      ) : (
        <ul className="space-y-1">
          {alerts.map((a) => (
            <li key={a.id}>
              <button
                onClick={() => { breakoutStore.markRead(a.id); onOpen(a.symbol, a.name); }}
                className={clsx("w-full rounded-sm border px-2 py-1.5 text-left transition hover:border-buy/40", a.read ? "border-line/10 opacity-75" : "border-line/25 bg-panel2/50")}
              >
                <div className="flex items-center gap-2">
                  {!a.read && <span aria-label="unread" className="h-1.5 w-1.5 shrink-0 rounded-full bg-buy" />}
                  <BreakoutBadge status={a.status} direction={a.direction} compact />
                  <span className="font-mono text-[10px] text-dim">{a.granularity.toUpperCase()}</span>
                  <span className="ml-auto font-mono text-[10px] text-dim">{time(a.at)}</span>
                </div>
                <p className="mt-1 line-clamp-3 text-[11.5px] leading-snug text-ink">{a.message}</p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
