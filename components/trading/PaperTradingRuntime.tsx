"use client";

import { useEffect } from "react";
import { getQuotes } from "@/lib/marketApi";
import { paperStore, Mark } from "@/lib/paper/store";
import { initCloud } from "@/lib/paper/cloud";

const POLL_MS = 15_000;

/**
 * Headless component: loads the saved paper account and keeps it supplied with
 * prices. Live symbols use the scanner's real quotes (refreshed ~every 20-30s
 * by the quote cache); simulated (Sim-badged) symbols get a small random walk
 * so limit / stop orders can actually trigger when no live feed is available.
 */
export default function PaperTradingRuntime() {
  useEffect(() => {
    paperStore.init();
    void initCloud();
    let stopped = false;
    const simulated: Record<string, number> = {};

    async function poll() {
      if (document.hidden) return;
      const { stocks } = await getQuotes("1h");
      if (stopped) return;
      const marks: Record<string, Mark> = {};
      for (const s of stocks) {
        if (s.isIndex) continue; // indices are not tradable
        let ltp = s.ltp;
        if (s.dataSource === "mock") {
          const prev = simulated[s.symbol] ?? s.ltp;
          ltp = Math.max(0.05, Math.round((prev + (Math.random() - 0.5) * prev * 0.0015) * 20) / 20);
          simulated[s.symbol] = ltp;
        }
        marks[s.symbol] = { ltp, changePct: s.changePct };
      }
      paperStore.updateMarks(marks);
    }

    poll();
    const id = setInterval(poll, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, []);

  return null;
}
