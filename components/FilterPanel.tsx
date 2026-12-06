"use client";

import { useState } from "react";
import clsx from "clsx";
import { IndicatorKey, AIStrategyKey, ScanFilters } from "@/types";
import { Granularity, GRANULARITIES } from "@/lib/granularity";
import { INDICATOR_LABELS, AI_STRATEGY_LABELS } from "@/lib/marketApi";
import { INDICATOR_GROUPS } from "@/lib/signalQuality";
import GlassCard from "./GlassCard";
import { ChevronDown, Sparkles, Zap } from "lucide-react";

const INDICATOR_KEYS = Object.keys(INDICATOR_LABELS) as IndicatorKey[];
const AI_STRATEGY_KEYS = (Object.keys(AI_STRATEGY_LABELS) as AIStrategyKey[])
  .filter((key) => key !== "TREND_INVERTER");

const REFRESH_OPTIONS = [
  { label: "Off", value: 0 },
  { label: "30s", value: 30 },
  { label: "1m", value: 60 },
  { label: "5m", value: 300 },
];

export default function FilterPanel({
  filters,
  onFiltersChange,
  search,
  onSearchChange,
  autoRefreshSec,
  onAutoRefreshChange,
  granularity,
  onGranularityChange,
}: {
  filters: ScanFilters;
  onFiltersChange: (f: ScanFilters) => void;
  search: string;
  onSearchChange: (s: string) => void;
  autoRefreshSec: number;
  onAutoRefreshChange: (n: number) => void;
  granularity: Granularity;
  onGranularityChange: (g: Granularity) => void;
}) {
  const [open, setOpen] = useState(true);

  // Signals require agreement between at least 2 DIFFERENT indicator groups
  // (see lib/signalQuality.ts), so a selection spanning fewer than 2 can never
  // match anything -- tell the user instead of silently returning nothing.
  const selectedGroups = new Set(filters.indicators.map((k) => INDICATOR_GROUPS[k] ?? "STRUCTURE")).size;
  const showGroupHint = filters.aiStrategies.length === 0 && filters.indicators.length > 0 && selectedGroups < 2;

  function toggleIndicator(key: IndicatorKey) {
    onFiltersChange({
      ...filters,
      indicators: filters.indicators.includes(key)
        ? filters.indicators.filter((k) => k !== key)
        : [...filters.indicators, key],
    });
  }

  function toggleAIStrategy(key: AIStrategyKey) {
    onFiltersChange({
      ...filters,
      aiStrategies: filters.aiStrategies.includes(key)
        ? filters.aiStrategies.filter((k) => k !== key)
        : [...filters.aiStrategies, key],
    });
  }

  return (
    <GlassCard className="p-5">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between text-left"
      >
        <span className="font-mono text-[11px] uppercase tracking-widest text-dim">Filters &amp; Strategy Modules</span>
        <ChevronDown size={15} className={clsx("text-dim transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div className="mt-5 space-y-6">
          {/* Candle granularity / mode */}
          <div>
            <h3 className="font-mono text-[11px] uppercase tracking-widest text-dim">Candle Granularity</h3>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(Object.keys(GRANULARITIES) as Granularity[]).map((g) => {
                const cfg = GRANULARITIES[g];
                const active = granularity === g;
                return (
                  <button
                    key={g}
                    onClick={() => onGranularityChange(g)}
                    aria-pressed={active}
                    className={clsx(
                      "rounded-sm border p-3 text-left transition",
                      active ? "border-buy/50 bg-buy/10" : "border-line/40 hover:border-buy/30"
                    )}
                  >
                    <p className={clsx("flex items-center gap-1.5 text-[13px] font-medium", active ? "text-buy" : "text-ink")}>
                      {g === "5m" && <Zap size={12} />}
                      {cfg.label}
                    </p>
                    <p className="mt-0.5 text-[11.5px] text-dim">{cfg.description}</p>
                  </button>
                );
              })}
            </div>
            {granularity === "5m" && (
              <p className="mt-2 text-[11px] text-watch">
                Scalp mode reacts faster but produces noisier, more frequent signals — sort by Historical Edge,
                not Confidence, and treat low-occurrence results cautiously.
              </p>
            )}
          </div>

          {/* Search + auto-refresh row */}
          <div className="flex flex-wrap items-end gap-4">
            <div className="min-w-[200px] flex-1">
              <label htmlFor="scan-search" className="font-mono text-[10.5px] uppercase tracking-widest text-dim">Search</label>
              <input
                id="scan-search"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search by name or symbol…"
                className="mt-1.5 w-full rounded-sm border border-line/40 bg-panel2 px-3 py-2 text-[13px] text-ink placeholder:text-dim"
              />
            </div>

            <div>
              <span id="auto-refresh-label" className="font-mono text-[10.5px] uppercase tracking-widest text-dim">Auto-refresh</span>
              <div className="mt-1.5 flex gap-1.5" role="group" aria-labelledby="auto-refresh-label">
                {REFRESH_OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    onClick={() => onAutoRefreshChange(o.value)}
                    aria-pressed={autoRefreshSec === o.value}
                    className={clsx(
                      "rounded-sm border px-2.5 py-2 text-[12px]",
                      autoRefreshSec === o.value ? "border-buy/50 bg-buy/10 text-buy" : "border-line/40 text-dim hover:text-ink"
                    )}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* AI Strategies */}
          <div>
            <h3 className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-widest text-dim">
              <Sparkles size={12} className="text-buy" /> Smart AI Trading Strategies
            </h3>
            <p className="mt-1 text-[11.5px] text-dim">
              Selecting one or more strategies below replaces raw indicator scoring with that strategy&apos;s own logic.
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {AI_STRATEGY_KEYS.map((key) => {
                const info = AI_STRATEGY_LABELS[key];
                const active = filters.aiStrategies.includes(key);
                return (
                  <button
                    key={key}
                    onClick={() => toggleAIStrategy(key)}
                    aria-pressed={active}
                    className={clsx(
                      "rounded-sm border p-3 text-left transition",
                      active ? "border-buy/50 bg-buy/10" : "border-line/40 hover:border-buy/30"
                    )}
                  >
                    <p className={clsx("text-[13px] font-medium", active ? "text-buy" : "text-ink")}>{info.label}</p>
                    <p className="mt-0.5 text-[11.5px] text-dim">{info.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Technical Indicators */}
          <div>
            <h3 className="font-mono text-[11px] uppercase tracking-widest text-dim">Technical Indicators</h3>
            <div className="mt-3 flex flex-wrap gap-2">
              {INDICATOR_KEYS.map((key) => (
                <button
                  key={key}
                  onClick={() => toggleIndicator(key)}
                  disabled={filters.aiStrategies.length > 0}
                  aria-pressed={filters.indicators.includes(key)}
                  className={clsx(
                    "rounded-sm border px-2.5 py-1.5 text-[12px] transition disabled:opacity-40",
                    filters.indicators.includes(key) ? "border-buy/50 bg-buy/10 text-buy" : "border-line/40 text-dim hover:text-ink"
                  )}
                >
                  {INDICATOR_LABELS[key]}
                </button>
              ))}
            </div>
            {showGroupHint && (
              <p role="status" className="mt-2.5 text-[11.5px] text-watch">
                A signal needs agreement from at least 2 different indicator groups (trend, momentum, oscillator, volume,
                structure). Your selection only covers {selectedGroups} — add an indicator from another group, or the scan
                will return no matches.
              </p>
            )}
          </div>
        </div>
      )}
    </GlassCard>
  );
}
