"use client";

import { useEffect, useState } from "react";
import clsx from "clsx";
import { getQuotes } from "@/lib/marketApi";
import { Stock } from "@/types";

export default function TickerTape() {
  const [stocks, setStocks] = useState<Stock[]>([]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const { stocks } = await getQuotes();
      if (!cancelled) setStocks(stocks);
    }
    load();
    const refetch = setInterval(load, 30_000); // matches getQuotes() cache TTL

    // small visual jitter between real refetches so the strip never looks frozen
    const jitter = setInterval(() => {
      setStocks((prev) => {
        if (!prev.some((s) => s.dataSource === "mock")) return prev; // all live: nothing to animate, skip the re-render
        return prev.map((s) => {
          if (s.dataSource === "live") return s; // never fake-move real prices
          const delta = (Math.random() - 0.5) * (s.ltp * 0.0015);
          const ltp = Math.round((s.ltp + delta) * 100) / 100;
          // keep the displayed change anchored to the same reference the quote started from
          const prevRef = s.ltp / (1 + s.changePct / 100);
          const changePct = prevRef ? Math.round(((ltp - prevRef) / prevRef) * 10000) / 100 : s.changePct;
          return { ...s, ltp, changePct };
        });
      });
    }, 2200);

    return () => {
      cancelled = true;
      clearInterval(refetch);
      clearInterval(jitter);
    };
  }, []);

  if (stocks.length === 0) return <div className="h-9 border-b border-line/10 bg-panel" />;

  const row = (keyPrefix: string) => (
    <div className="flex items-center gap-8 pr-8">
      {stocks.map((s) => (
        <span key={`${keyPrefix}-${s.symbol}`} className="flex items-center gap-2 whitespace-nowrap font-mono text-[12px] tnum">
          <span
            className={clsx("h-1 w-1 rounded-full", s.dataSource === "live" ? "bg-buy" : "bg-dim/50")}
            title={s.dataSource === "live" ? "Live price" : "Simulated price"}
          />
          <span className="text-dim">{s.symbol}</span>
          <span className="text-ink">{s.ltp.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
          <span className={clsx(s.changePct >= 0 ? "text-buy" : "text-sell")}>
            {s.changePct >= 0 ? "▲" : "▼"} {Math.abs(s.changePct).toFixed(2)}%
          </span>
        </span>
      ))}
    </div>
  );

  return (
    <div className="relative h-9 overflow-hidden border-b border-line/10 bg-panel">
      <div className="flex h-full animate-ticker items-center">
        {row("a")}
        <div aria-hidden="true" className="flex items-center">
          {row("b")}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-0 w-12 bg-gradient-to-r from-panel to-transparent" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-panel to-transparent" />
    </div>
  );
}
