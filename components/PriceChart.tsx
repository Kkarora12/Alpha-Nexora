"use client";

import { useMemo, useState } from "react";
import { Candle } from "@/types";
import { Granularity, GRANULARITIES } from "@/lib/granularity";

export default function PriceChart({ candles, granularity = "1h" }: { candles: Candle[]; granularity?: Granularity }) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 880;
  const height = 200;
  const padding = 28;

  const { points, min, max, count } = useMemo(() => {
    const recent = candles.slice(-180); // keep the chart readable (~30 trading days of hourly candles)
    const closes = recent.map((c) => c.close);
    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const range = max - min || 1;
    const points = recent.map((c, i) => {
      const x = padding + (i / (recent.length - 1 || 1)) * (width - padding * 2);
      const y = height - padding - ((c.close - min) / range) * (height - padding * 2);
      return { x, y, close: c.close, time: c.time };
    });
    return { points, min, max, count: recent.length };
  }, [candles]);

  if (points.length === 0) return null;

  const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${height - padding} L ${points[0].x.toFixed(1)} ${height - padding} Z`;
  const rising = points[points.length - 1].close >= points[0].close;
  const lineColor = rising ? "#00E58A" : "#FF4757";

  return (
    <div className="relative w-full">
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full touch-pan-y" preserveAspectRatio="none" role="img" aria-label="Recent price chart">
        <defs>
          <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={lineColor} stopOpacity="0.2" />
            <stop offset="100%" stopColor={lineColor} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((frac) => (
          <line
            key={frac}
            x1={padding}
            x2={width - padding}
            y1={padding + frac * (height - padding * 2)}
            y2={padding + frac * (height - padding * 2)}
            stroke="rgb(var(--c-line) / 0.1)"
          />
        ))}
        <path d={areaPath} fill="url(#priceFill)" />
        <path d={linePath} fill="none" stroke={lineColor} strokeWidth="1.75" />
        {hover !== null && points[hover] && (
          <g>
            <line x1={points[hover].x} x2={points[hover].x} y1={padding} y2={height - padding} stroke="rgb(var(--c-line) / 0.3)" />
            <circle cx={points[hover].x} cy={points[hover].y} r="3.5" fill={lineColor} />
          </g>
        )}
        <rect
          width={width}
          height={height}
          fill="transparent"
          onPointerMove={(e) => {
            const rect = (e.target as SVGRectElement).getBoundingClientRect();
            const ratio = (e.clientX - rect.left) / rect.width;
            setHover(Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1)))));
          }}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
      <div className="mt-1 flex justify-between font-mono text-[10.5px] text-dim">
        <span>{min.toFixed(2)}</span>
        <span>
          Last {count} {GRANULARITIES[granularity].candleMinutes === 60 ? "hourly" : `${GRANULARITIES[granularity].candleMinutes}-minute`} candles
        </span>
        <span>{max.toFixed(2)}</span>
      </div>
      {hover !== null && points[hover] && (
        <div
          className="pointer-events-none absolute -top-2 rounded-sm border border-line/40 bg-panel2 px-2 py-1 font-mono text-[11px] text-ink shadow-glass"
          style={{ left: `${(points[hover].x / width) * 100}%`, transform: "translate(-50%, -100%)" }}
        >
          {points[hover].close.toFixed(2)} ·{" "}
          {new Date(points[hover].time * 1000).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
        </div>
      )}
    </div>
  );
}
