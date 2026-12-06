import clsx from "clsx";
import { Signal } from "@/types";

const STYLES: Record<Signal, string> = {
  BUY: "bg-buy/10 text-buy border-buy/40",
  SELL: "bg-sell/10 text-sell border-sell/40",
  WATCH: "bg-watch/10 text-watch border-watch/40",
};

export default function SignalBadge({ signal }: { signal: Signal }) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-mono font-medium tracking-wide",
        STYLES[signal]
      )}
    >
      <span
        className={clsx("h-1.5 w-1.5 rounded-full", {
          "bg-buy": signal === "BUY",
          "bg-sell": signal === "SELL",
          "bg-watch": signal === "WATCH",
        })}
      />
      {signal}
    </span>
  );
}
