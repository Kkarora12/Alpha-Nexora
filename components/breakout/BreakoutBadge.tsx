import clsx from "clsx";
import { ArrowDown, ArrowUp, CircleCheck, CircleX, Hourglass } from "lucide-react";
import { BREAKOUT_DESCRIPTIONS, BREAKOUT_LABELS, BreakoutStatus } from "@/lib/breakout/analyze";

const STYLE: Record<BreakoutStatus, string> = {
  PRE_BREAKOUT: "border-watch/50 bg-watch/10 text-watch",
  BREAKOUT_CONFIRMED: "border-buy/50 bg-buy/10 text-buy",
  BREAKOUT_FAILED: "border-sell/50 bg-sell/10 text-sell",
};

const ICON = { PRE_BREAKOUT: Hourglass, BREAKOUT_CONFIRMED: CircleCheck, BREAKOUT_FAILED: CircleX } as const;

/** Pre-Breakout / Breakout Confirmed / Breakout Failed, with direction (↑ breakout through resistance, ↓ breakdown through support). */
export default function BreakoutBadge({ status, direction, compact = false, className }: { status: BreakoutStatus; direction?: 1 | -1; compact?: boolean; className?: string }) {
  const Icon = ICON[status];
  return (
    <span
      title={`${BREAKOUT_LABELS[status]} — ${BREAKOUT_DESCRIPTIONS[status]}`}
      className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-sm border font-mono font-medium", compact ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-1 text-[11px]", STYLE[status], className)}
    >
      <Icon size={compact ? 10 : 12} />
      {BREAKOUT_LABELS[status]}
      {direction !== undefined && (direction > 0 ? <ArrowUp size={compact ? 10 : 11} aria-label="upside" /> : <ArrowDown size={compact ? 10 : 11} aria-label="downside" />)}
    </span>
  );
}
