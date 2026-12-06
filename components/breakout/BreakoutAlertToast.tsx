"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import BreakoutBadge from "./BreakoutBadge";
import { breakoutStore } from "@/lib/breakout/alertsStore";
import { useBreakout } from "@/lib/breakout/useBreakout";

/** Pops up when a scan raises new alerts. Click to open the chart; it dismisses itself after a few seconds. */
export default function BreakoutAlertToast({ onOpen }: { onOpen: (symbol: string, name: string) => void }) {
  const { fresh } = useBreakout();
  const key = fresh.map((a) => a.id).join("|");
  const [dismissed, setDismissed] = useState("");

  useEffect(() => {
    if (!key) return;
    const t = setTimeout(() => setDismissed(key), 9000);
    return () => clearTimeout(t);
  }, [key]);

  if (!key || dismissed === key) return null;
  const shown = fresh.slice(0, 3);
  return (
    <div role="status" aria-live="polite" className="fixed bottom-4 right-4 z-[60] w-[min(92vw,360px)] space-y-2">
      {shown.map((a) => (
        <div key={a.id} className="rounded-sm border border-line/30 bg-panel p-2.5 shadow-glass">
          <div className="flex items-center gap-2">
            <BreakoutBadge status={a.status} direction={a.direction} compact />
            <span className="font-mono text-[11px] text-ink">{a.symbol}</span>
            <button aria-label="Dismiss" onClick={() => { setDismissed(key); breakoutStore.dismissFresh(); }} className="ml-auto text-dim hover:text-ink"><X size={13} /></button>
          </div>
          <button onClick={() => { breakoutStore.markRead(a.id); setDismissed(key); onOpen(a.symbol, a.name); }} className="mt-1 block text-left text-[11.5px] leading-snug text-dim hover:text-ink">{a.message}</button>
        </div>
      ))}
      {fresh.length > shown.length && <p className="text-right text-[11px] text-dim">+{fresh.length - shown.length} more in the alerts tab</p>}
    </div>
  );
}
