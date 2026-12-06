import clsx from "clsx";
import BreakoutBadge from "./BreakoutBadge";
import { BREAKOUT_LABELS, BreakoutStatus } from "@/lib/breakout/analyze";
import type { RadarItem } from "@/lib/breakout/alerts";

const inr = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SECTIONS: BreakoutStatus[] = ["PRE_BREAKOUT", "BREAKOUT_CONFIRMED", "BREAKOUT_FAILED"];

const sectionTone: Record<BreakoutStatus, string> = {
  PRE_BREAKOUT: "text-watch border-watch/20 bg-watch/5",
  BREAKOUT_CONFIRMED: "text-buy border-buy/20 bg-buy/5",
  BREAKOUT_FAILED: "text-sell border-sell/20 bg-sell/5",
};

/** Three distinct breakout buckets, presented as a compact vertical sidebar. */
export default function RadarList({ radar, onOpen }: { radar: RadarItem[]; onOpen: (symbol: string, name: string) => void }) {
  return (
    <div className="space-y-3">
      {SECTIONS.map((status) => {
        const items = radar.filter((r) => r.status === status);
        return (
          <section key={status} aria-label={BREAKOUT_LABELS[status]} className="overflow-hidden rounded-lg border border-line/15 bg-panel2/20">
            <h3 className={clsx("flex items-center justify-between gap-2 border-b px-2.5 py-2 font-mono text-[9px] font-semibold uppercase tracking-[0.12em]", sectionTone[status])}>
              <span>{BREAKOUT_LABELS[status]}</span>
              <span className="rounded bg-panel2/80 px-1.5 py-0.5 text-[9px]">{items.length}</span>
            </h3>
            {items.length === 0 ? (
              <p className="px-2.5 py-3 text-[10px] leading-relaxed text-dim">No stocks currently in this category.</p>
            ) : (
              <ul className="max-h-[210px] space-y-1 overflow-y-auto p-1.5">
                {items.map((r) => (
                  <li key={r.symbol}>
                    <button onClick={() => onOpen(r.symbol, r.name)} className="w-full rounded-md border border-line/10 bg-panel2/35 px-2 py-2 text-left transition hover:border-buy/35 hover:bg-panel2/70">
                      <div className="flex items-center gap-1.5">
                        <span className="min-w-0 truncate font-mono text-[11px] font-semibold text-ink">{r.symbol}</span>
                        <BreakoutBadge status={r.status} direction={r.direction} compact className="!px-1 !py-0 !text-[8px]" />
                      </div>
                      <div className="mt-1 flex items-center gap-1 font-mono text-[9px] text-dim tnum">
                        <span>₹{inr(r.price)}</span>
                        <span className={clsx("ml-auto", r.changePct >= 0 ? "text-buy" : "text-sell")}>{r.changePct >= 0 ? "+" : ""}{r.changePct.toFixed(2)}%</span>
                        <span title="Setup score">{r.score}</span>
                      </div>
                      <div className="mt-1 h-1 overflow-hidden rounded-full bg-line/10"><div className={clsx("h-full", status === "BREAKOUT_FAILED" ? "bg-sell" : status === "BREAKOUT_CONFIRMED" ? "bg-buy" : "bg-watch")} style={{ width: `${r.score}%` }} /></div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
