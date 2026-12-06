import clsx from "clsx";
import { CandlestickChart } from "lucide-react";

/** The "Trade" action shown beside every stock. Indices can't be bought or sold directly. */
export default function TradeButton({
  symbol,
  disabled,
  onClick,
  compact = false,
  className,
}: {
  symbol: string;
  disabled?: boolean;
  onClick: () => void;
  compact?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={disabled ? "Indices can't be traded directly" : `Place a paper trade in ${symbol}`}
      aria-label={`Trade ${symbol}`}
      onClick={(e) => {
        e.stopPropagation(); // don't toggle the table row underneath
        onClick();
      }}
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-sm border border-buy/50 bg-buy/10 font-mono uppercase tracking-wider text-buy transition hover:bg-buy/20 disabled:cursor-not-allowed disabled:border-line/20 disabled:bg-transparent disabled:text-dim/50",
        compact ? "px-2 py-1 text-[10.5px]" : "px-3 py-1.5 text-[11.5px]",
        className
      )}
    >
      <CandlestickChart size={compact ? 12 : 13} /> Trade
    </button>
  );
}
