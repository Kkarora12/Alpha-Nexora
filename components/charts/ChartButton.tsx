import clsx from "clsx";
import { ChartLine } from "lucide-react";

/** Opens the live chart for a stock. Works for indices too (unlike Trade). */
export default function ChartButton({ symbol, onClick, compact = false, className }: { symbol: string; onClick: () => void; compact?: boolean; className?: string }) {
  return (
    <button
      type="button"
      title={`Open live chart for ${symbol}`}
      aria-label={`Chart ${symbol}`}
      onClick={(e) => {
        e.stopPropagation(); // don't toggle the table row underneath
        onClick();
      }}
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-sm border border-line/40 font-mono uppercase tracking-wider text-dim transition hover:border-buy/40 hover:text-ink",
        compact ? "px-2 py-1 text-[10.5px]" : "px-3 py-1.5 text-[11.5px]",
        className
      )}
    >
      <ChartLine size={compact ? 12 : 13} /> Chart
    </button>
  );
}
