"use client";

import { useEffect, useState } from "react";
import type { ChartInterval } from "./intervals";
import type { ChartPayload } from "./types";

const POLL_MS = 15_000;

type Result = { key: string; payload?: ChartPayload; error?: string };

/**
 * Loads candles for one symbol/interval and refreshes them every ~15s while the tab is
 * visible. Switching symbol/interval cancels the in-flight request. A failed refresh
 * keeps showing the last good data and reports an error instead of blanking the chart.
 */
export function useChartData(symbol: string, interval: ChartInterval) {
  const key = `${symbol}|${interval}`;
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    let stopped = false;
    const controller = new AbortController();

    async function load() {
      try {
        const res = await fetch(`/api/market/chart?symbol=${encodeURIComponent(symbol)}&interval=${interval}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`status ${res.status}`);
        const payload = (await res.json()) as ChartPayload;
        if (!Array.isArray(payload.candles)) throw new Error("bad payload");
        if (!stopped) setResult({ key, payload });
      } catch (e) {
        if (stopped || (e instanceof DOMException && e.name === "AbortError")) return;
        setResult((prev) => ({ key, payload: prev?.key === key ? prev.payload : undefined, error: "Couldn't refresh chart data — retrying…" }));
      }
    }

    void load();
    const id = setInterval(() => {
      if (!document.hidden) void load();
    }, POLL_MS);
    return () => {
      stopped = true;
      controller.abort();
      clearInterval(id);
    };
  }, [symbol, interval, key]);

  const current = result?.key === key ? result : null;
  return { data: current?.payload ?? null, error: current?.error ?? null, loading: current === null };
}
