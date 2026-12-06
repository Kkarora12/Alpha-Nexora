import clsx from "clsx";
import { Check, Minus, X } from "lucide-react";
import { BREAKOUT_DESCRIPTIONS, BREAKOUT_LABELS } from "@/lib/breakout/analyze";
import type { BreakoutInfo } from "@/types";
import BreakoutBadge from "./BreakoutBadge";

const inr = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Why a stock was classified the way it was: each test with its evidence, plus the trade plan. */
export default function BreakoutDetails({ b, ltp, horizonLabel }: { b: BreakoutInfo; ltp?: number; horizonLabel?: string }) {
  const reference = b.status === "BREAKOUT_FAILED";
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <BreakoutBadge status={b.status} direction={b.direction} />
        <span className="text-[12px] text-dim">{BREAKOUT_DESCRIPTIONS[b.status]}</span>
        <span className="ml-auto font-mono text-[11px] text-dim">
          Setup score <span className="text-ink">{b.score}</span>/100
        </span>
      </div>

      <ul className="grid gap-1.5 sm:grid-cols-2">
        {b.factors.map((f) => (
          <li key={f.key} className="flex items-start gap-2 text-[12px]">
            <span className={clsx("mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full", !f.applicable ? "bg-dim/20 text-dim" : f.passed ? "bg-buy/20 text-buy" : "bg-sell/20 text-sell")}>
              {!f.applicable ? <Minus size={10} /> : f.passed ? <Check size={10} /> : <X size={10} />}
            </span>
            <span>
              <span className="text-ink">{f.label}</span>
              <span className="block text-[11.5px] text-dim">{f.detail}</span>
            </span>
          </li>
        ))}
      </ul>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          ["Level", inr(b.level), "text-ink"],
          [reference ? "Entry (reverse, ref.)" : "Entry (fixed trigger)", inr(b.plan.entry), "text-ink"],
          ["Stop loss", inr(b.plan.stopLoss), "text-sell"],
          ["Target", inr(b.plan.target), "text-buy"],
        ].map(([label, value, tone]) => (
          <div key={label} className="rounded-sm border border-line/15 bg-panel2/50 px-2.5 py-1.5">
            <div className="font-mono text-[9.5px] uppercase tracking-widest text-dim">{label}</div>
            <div className={clsx("font-mono text-[13px] tnum", tone)}>{value}</div>
          </div>
        ))}
      </div>
      <p className="text-[11.5px] text-dim">
        Reward : risk <span className="font-mono text-ink">{b.plan.riskReward.toFixed(1)}</span>
        {ltp !== undefined && <> · last price <span className="font-mono text-ink">{inr(ltp)}</span></>}
        {b.plan.liveRiskReward !== undefined && !reference && <> · reward : risk from here <span className="font-mono text-ink">{b.plan.liveRiskReward.toFixed(1)}</span></>}
        {reference && " · a failed breakout is a warning (exit/avoid), not an order suggestion"}
      </p>

      {b.plan.entryNote && (
        <p className={clsx("text-[12px] leading-relaxed", b.plan.extended ? "text-sell" : "text-ink")}>
          {b.plan.entryNote}
          {b.plan.entryZone && !reference && <> Retest zone: <span className="font-mono">{inr(b.plan.entryZone.low)}–{inr(b.plan.entryZone.high)}</span>.</>}
        </p>
      )}
      <p className="text-[11px] text-dim">
        Signal <span className="font-mono">{b.signalId}</span> · levels fixed at setup · status changed {b.signalAge === 0 ? "on the latest candle" : `${b.signalAge} candle${b.signalAge === 1 ? "" : "s"} ago`}
        {b.phase === "triggered" && " · break triggered, awaiting hold test"}
      </p>

      {b.timing && (
        <div className="rounded-sm border border-line/20 bg-panel2/50 px-3 py-2">
          <div className="font-mono text-[9.5px] uppercase tracking-widest text-dim">
            {b.timing.kind === "expected" ? "When might it break out?" : b.timing.kind === "hold-test" ? "When is it confirmed?" : "When"}
          </div>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink">{b.timing.summary}</p>
        </div>
      )}

      {b.status === "PRE_BREAKOUT" && (
        <p className="text-[12px] leading-relaxed text-ink">
          {b.followThrough && b.followThrough.occurrences > 0 ? (
            <>
              <span className="font-mono text-[10.5px] uppercase tracking-widest text-dim">Track record on this stock — </span>
              {b.followThrough.occurrences} earlier pre-breakout setup{b.followThrough.occurrences === 1 ? "" : "s"}; <span className="font-mono">{b.followThrough.brokeOut}</span> closed beyond the level within {horizonLabel ?? `${b.followThrough.horizonCandles} candles`} (
              <span className="font-mono font-medium">{b.followThrough.rate}%</span>). A setup breaking out is not the same as it being profitable, and {b.followThrough.occurrences < 15 ? "this is a small sample — " : ""}past behaviour is no guarantee.
              {b.followThrough.pooled && b.followThrough.pooled.occurrences > b.followThrough.occurrences && (
                <> Across all {b.followThrough.pooled.stocks} scanned stocks with history: <span className="font-mono">{b.followThrough.pooled.occurrences}</span> setups, <span className="font-mono font-medium">{b.followThrough.pooled.rate}%</span> broke out.</>
              )}
            </>
          ) : b.followThrough?.pooled ? (
            <>
              <span className="font-mono text-[10.5px] uppercase tracking-widest text-dim">Track record — </span>
              No completed earlier setups on this stock, but across {b.followThrough.pooled.stocks} scanned stocks <span className="font-mono">{b.followThrough.pooled.occurrences}</span> setups, <span className="font-mono font-medium">{b.followThrough.pooled.rate}%</span> broke out within {horizonLabel ?? "3 days"}.
            </>
          ) : (
            <span className="text-dim">No completed earlier pre-breakout setups on this stock to learn from.</span>
          )}
        </p>
      )}
      <p className="text-[10.5px] text-dim">{BREAKOUT_LABELS[b.status]} is a rule-based classification of price and volume, not a prediction.</p>
    </div>
  );
}
