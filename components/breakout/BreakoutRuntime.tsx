"use client";

import { useEffect } from "react";
import { generateAIStrategySignal, getQuotes } from "@/lib/marketApi";
import type { Granularity } from "@/lib/granularity";
import { breakoutStore } from "@/lib/breakout/alertsStore";
import type { RadarItem } from "@/lib/breakout/alerts";
import { useBreakout } from "@/lib/breakout/useBreakout";

const EVERY_MS = 30_000;

/**
 * Headless: every ~30s it classifies every stock with the SAME signal generator the scanner uses
 * (so the radar and the scan table never disagree), feeds the result to the alert store, and the
 * store decides which stocks just entered a new breakout category.
 */
export default function BreakoutRuntime({ granularity }: { granularity: Granularity }) {
  const { enabled } = useBreakout();

  useEffect(() => {
    breakoutStore.init();
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;

    async function evaluate() {
      const { stocks } = await getQuotes(granularity);
      const items: RadarItem[] = [];
      const evaluated: string[] = [];
      let i = 0;
      for (const stock of stocks) {
        if (stopped) return;
        if (stock.isIndex || stock.candles.length < 60) continue; // indices have no volume and can't be traded
        evaluated.push(stock.symbol);
        const gen = generateAIStrategySignal(stock, "BREAKOUT_BLITZ");
        const b = gen?.breakout;
        if (b) {
          items.push({
            symbol: stock.symbol, name: stock.name, status: b.status, direction: b.direction, level: b.level, price: stock.ltp,
            changePct: stock.changePct, score: b.score, distancePct: b.distancePct, plan: b.plan, summary: b.summary, ageCandles: b.ageCandles,
          });
        }
        if (++i % 8 === 0) await new Promise((r) => setTimeout(r, 0)); // keep the UI responsive
      }
      if (!stopped) breakoutStore.ingest(granularity, items, evaluated, Date.now());
    }

    const first = setTimeout(evaluate, 1500);
    const id = setInterval(evaluate, EVERY_MS);
    return () => {
      stopped = true;
      clearTimeout(first);
      clearInterval(id);
    };
  }, [granularity, enabled]);

  return null;
}
