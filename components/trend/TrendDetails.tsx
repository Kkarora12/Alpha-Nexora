import clsx from "clsx";
import { Check, X } from "lucide-react";
import { TREND_KIND_LABELS } from "@/lib/trend/rider";
import type { TrendInfo } from "@/types";

const inr = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Why Trend Rider issued a signal: the kind of opportunity, each piece of evidence, and the fixed trade plan. */
export default function TrendDetails({ t, ltp }: { t: TrendInfo; ltp?: number }) {
  const p = t.plan;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className={clsx("rounded-sm border px-2 py-0.5 font-mono text-[11px]", t.direction > 0 ? "border-buy/40 text-buy" : "border-sell/40 text-sell")}>
          {TREND_KIND_LABELS[t.kind]} · {t.direction > 0 ? "Up" : "Down"}
        </span>
        <span className="ml-auto font-mono text-[11px] text-dim">
          Trend score <span className="text-ink">{t.score}</span>/100 · ADX <span className="text-ink">{t.adx.toFixed(0)}</span> · efficiency <span className="text-ink">{Math.round(t.efficiency * 100)}%</span>
        </span>
      </div>

      <ul className="grid gap-1.5 sm:grid-cols-2">
        {t.factors.map((f) => (
          <li key={f.key} className="flex items-start gap-2 text-[12px]">
            <span className={clsx("mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full", f.passed ? "bg-buy/20 text-buy" : "bg-sell/20 text-sell")}>
              {f.passed ? <Check size={10} /> : <X size={10} />}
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
          ["Entry (signal price)", inr(p.entry), "text-ink"],
          ["Stop loss (fixed)", inr(p.stopLoss), "text-sell"],
          ["Target (fixed)", inr(p.target), "text-buy"],
          ["Trailing stop (advisory)", p.trailStop !== undefined ? inr(p.trailStop) : "—", "text-ink"],
        ].map(([label, value, tone]) => (
          <div key={label} className="rounded-sm border border-line/15 bg-panel2/50 px-2.5 py-1.5">
            <div className="font-mono text-[9.5px] uppercase tracking-widest text-dim">{label}</div>
            <div className={clsx("font-mono text-[13px] tnum", tone)}>{value}</div>
          </div>
        ))}
      </div>
      <p className="text-[11.5px] text-dim">
        Reward : risk <span className="font-mono text-ink">{p.riskReward.toFixed(1)}</span>
        {ltp !== undefined && <> · last price <span className="font-mono text-ink">{inr(ltp)}</span></>}
        {p.progressR !== undefined && <> · progress <span className="font-mono text-ink">{p.progressR >= 0 ? "+" : ""}{p.progressR.toFixed(1)}R</span></>}
        {p.liveRiskReward !== undefined && <> · reward : risk from here <span className="font-mono text-ink">{p.liveRiskReward.toFixed(1)}</span></>}
      </p>
      {p.entryNote && <p className={clsx("text-[12px] leading-relaxed", p.extended ? "text-sell" : "text-ink")}>{p.entryNote}</p>}
      <p className="text-[11px] text-dim">
        Signal <span className="font-mono">{t.signalId}</span> · issued {t.signalAge === 0 ? "on the latest candle" : `${t.signalAge} candle${t.signalAge === 1 ? "" : "s"} ago`} · entry, stop and target do not move until it ends.
      </p>
      <p className="text-[10.5px] text-dim">Trend Rider is a rule-based read of trend quality, not a prediction.</p>
    </div>
  );
}
