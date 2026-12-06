"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { Check, Loader2 } from "lucide-react";

const STAGES = [
  "Connecting to live market data APIs",
  "Fetching the latest market data",
  "Scanning all available stocks",
  "Calculating technical indicators",
  "Applying selected strategy filters",
];

export default function ScanProgress({ active }: { active: boolean }) {
  const [stageIndex, setStageIndex] = useState(0);

  useEffect(() => {
    if (!active) return;
    const interval = setInterval(() => {
      setStageIndex((i) => Math.min(i + 1, STAGES.length - 1));
    }, 420);
    return () => {
      clearInterval(interval);
      setStageIndex(0); // start from the first stage next time
    };
  }, [active]);

  if (!active) return null;

  return (
    <div className="space-y-2.5">
      {STAGES.map((stage, i) => {
        const done = i < stageIndex;
        const current = i === stageIndex;
        return (
          <div key={stage} className="flex items-center gap-3 font-mono text-[12.5px]">
            <span
              className={clsx(
                "flex h-5 w-5 items-center justify-center rounded-full border",
                done ? "border-buy bg-buy/10 text-buy" : current ? "border-buy/60 text-buy" : "border-line/40 text-dim"
              )}
            >
              {done ? <Check size={12} /> : current ? <Loader2 size={11} className="animate-spin" /> : i + 1}
            </span>
            <span className={done || current ? "text-ink" : "text-dim"}>{stage}…</span>
          </div>
        );
      })}
    </div>
  );
}
