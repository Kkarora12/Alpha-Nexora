"use client";

import { useEffect, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, IPriceLine, ISeriesMarkersPluginApi, UTCTimestamp, Time, CandlestickData, HistogramData, AutoscaleInfo } from "lightweight-charts";
import type { Candle } from "@/types";
import { barIndexAtOrBefore, toChartTime } from "@/lib/chart/intervals";
import { bollingerPoints, emaPoints, hasVolume, vwapSessions, Point } from "@/lib/chart/overlays";

// ---------------------------------------------------------------------------
// Canvas chart (TradingView Lightweight Charts) with:
//  * a live last candle (updated from the latest price between data refreshes),
//  * EMA / VWAP / Bollinger overlays and a volume histogram,
//  * horizontal lines (paper positions & pending orders) and BUY/SELL trade markers.
// The library is imported dynamically, so it only loads when a chart is opened.
// Imperative by nature: it keeps the library objects in refs and syncs them from props.
// ---------------------------------------------------------------------------

type Lib = typeof import("lightweight-charts");

export type ChartLine = { id: string; price: number; label: string; tone: "buy" | "sell" | "watch" | "ink" };
export type ChartMarker = { time: number; side: "BUY" | "SELL"; text: string };
export type ChartType = "candles" | "line";
export type OverlayToggles = { ema20: boolean; ema50: boolean; vwap: boolean; bollinger: boolean; volume: boolean };
export type HoverBar = { time: number; open: number; high: number; low: number; close: number; volume: number } | null;

type Props = {
  candles: Candle[];
  /** Changes when the symbol or interval changes: triggers a full reload + re-fit. */
  resetKey: string;
  livePrice?: number;
  type?: ChartType;
  overlays: OverlayToggles;
  lines: ChartLine[];
  markers: ChartMarker[];
  intraday: boolean;
  onHover?: (bar: HoverBar) => void;
};

type Palette = ReturnType<typeof readPalette>;

function rgb(name: string, fallback: [number, number, number]): [number, number, number] {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const parts = raw.split(/\s+/).map(Number);
  return parts.length === 3 && parts.every(Number.isFinite) ? (parts as [number, number, number]) : fallback;
}
const css = ([r, g, b]: [number, number, number], a = 1) => (a === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${a})`);

function readPalette() {
  const buy = rgb("--c-buy", [0, 153, 92]);
  const sell = rgb("--c-sell", [229, 57, 53]);
  const dim = rgb("--c-dim", [100, 112, 124]);
  const line = rgb("--c-line", [15, 23, 32]);
  const ink = rgb("--c-ink", [16, 20, 26]);
  const watch = rgb("--c-watch", [255, 176, 32]);
  return { buy, sell, dim, line, ink, watch };
}

function chartOptions(p: Palette, lib: Lib) {
  return {
    layout: { background: { type: lib.ColorType.Solid, color: "transparent" }, textColor: css(p.dim), fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 11 },
    grid: { vertLines: { color: css(p.line, 0.06) }, horzLines: { color: css(p.line, 0.06) } },
    crosshair: { vertLine: { color: css(p.dim, 0.7), labelBackgroundColor: css(p.dim) }, horzLine: { color: css(p.dim, 0.7), labelBackgroundColor: css(p.dim) } },
    rightPriceScale: { borderColor: css(p.line, 0.15) },
    timeScale: { borderColor: css(p.line, 0.15), timeVisible: true, secondsVisible: false, rightOffset: 4 },
  };
}

const candleOptions = (p: Palette) => ({
  upColor: css(p.buy), downColor: css(p.sell), borderVisible: false,
  wickUpColor: css(p.buy), wickDownColor: css(p.sell),
});

const toneColor = (p: Palette, tone: ChartLine["tone"]) => css(tone === "buy" ? p.buy : tone === "sell" ? p.sell : tone === "watch" ? p.watch : p.ink);

const OVERLAY_STYLE: Record<string, { color: string; width: 1 | 2; dashed?: boolean }> = {
  ema20: { color: "rgb(255, 176, 32)", width: 1 },
  ema50: { color: "rgb(66, 135, 245)", width: 1 },
  vwap: { color: "rgb(171, 108, 255)", width: 2 },
  bbUpper: { color: "rgba(128, 140, 160, 0.9)", width: 1, dashed: true },
  bbMid: { color: "rgba(128, 140, 160, 0.55)", width: 1 },
  bbLower: { color: "rgba(128, 140, 160, 0.9)", width: 1, dashed: true },
};

const shiftLine = (c: Candle, value = c.close) => ({ time: toChartTime(c.time) as UTCTimestamp, value });
const shiftBar = (c: Candle): CandlestickData<Time> => ({ time: toChartTime(c.time) as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close });
const shiftPoint = (p: Point) => ({ time: toChartTime(p.time) as UTCTimestamp, value: p.value });

export default function LiveChart({ candles, resetKey, livePrice, type = "candles", overlays, lines, markers, intraday, onHover }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [themeTick, setThemeTick] = useState(0); // bumps on light/dark switch so colour-dependent items redraw

  const libRef = useRef<Lib | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeries = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const lineSeries = useRef<ISeriesApi<"Line"> | null>(null);
  const volumeSeries = useRef<ISeriesApi<"Histogram"> | null>(null);
  const overlaySeries = useRef<Record<string, ISeriesApi<"Line">>>({});
  const priceLines = useRef<IPriceLine[]>([]);
  const markerPlugin = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const lineMarkerPlugin = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const palette = useRef<Palette | null>(null);
  const loadedKey = useRef("");
  const planRange = useRef<{ min: number; max: number } | null>(null);
  const lastTime = useRef(0);

  // latest props, readable from library callbacks / other effects (declared first so they sync first)
  const candlesRef = useRef(candles);
  const liveRef = useRef(livePrice);
  const hoverRef = useRef(onHover);
  useEffect(() => {
    candlesRef.current = candles;
    liveRef.current = livePrice;
    hoverRef.current = onHover;
  });

  function volumeBar(c: Candle): HistogramData<Time> {
    const p = palette.current as Palette;
    return { time: toChartTime(c.time) as UTCTimestamp, value: c.volume, color: css(c.close >= c.open ? p.buy : p.sell, 0.35) };
  }

  /** Draw the latest price into the last candle (extends high/low like a real tick). */
  function applyLive() {
    const cs = candleSeries.current;
    const ls = lineSeries.current;
    const all = candlesRef.current;
    const price = liveRef.current;
    if (!cs || !ls || !price || all.length === 0) return;
    const last = all[all.length - 1];
    cs.update(shiftBar({ ...last, high: Math.max(last.high, price), low: Math.min(last.low, price), close: price }));
    ls.update(shiftLine(last, price));
  }

  // ---- create / destroy the chart ----
  useEffect(() => {
    let disposed = false;
    let observer: MutationObserver | null = null;

    import("lightweight-charts").then((lib) => {
      const el = containerRef.current;
      if (disposed || !el) return;
      const p = readPalette();
      palette.current = p;
      libRef.current = lib;

      const chart = lib.createChart(el, { autoSize: true, ...chartOptions(p, lib) });
      const cs = chart.addSeries(lib.CandlestickSeries, candleOptions(p));
      const ls = chart.addSeries(lib.LineSeries, { color: css(p.ink), lineWidth: 2, visible: false, crosshairMarkerVisible: true });
      const vs = chart.addSeries(lib.HistogramSeries, { priceFormat: { type: "volume" }, priceScaleId: "volume", lastValueVisible: false, priceLineVisible: false });
      chart.priceScale("volume").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });

      // The legend reads the bar from the candle data itself, so it works the same in candle and line mode.
      chart.subscribeCrosshairMove((param) => {
        if (param.time === undefined || typeof param.time !== "number") return hoverRef.current?.(null);
        const all = candlesRef.current;
        const i = barIndexAtOrBefore(all, param.time - toChartTime(0));
        if (i < 0) return hoverRef.current?.(null);
        const c = all[i];
        hoverRef.current?.({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume });
      });

      chartRef.current = chart;
      candleSeries.current = cs;
      lineSeries.current = ls;
      volumeSeries.current = vs;
      markerPlugin.current = lib.createSeriesMarkers(cs, []);
      lineMarkerPlugin.current = lib.createSeriesMarkers(ls, []);

      // follow the app's light/dark theme
      observer = new MutationObserver(() => {
        const np = readPalette();
        palette.current = np;
        chart.applyOptions(chartOptions(np, lib));
        cs.applyOptions(candleOptions(np));
        ls.applyOptions({ color: css(np.ink) });
        loadedKey.current = ""; // volume bar colours depend on the palette: reload data
        setThemeTick((t) => t + 1);
      });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
      setReady(true);
    });

    return () => {
      disposed = true;
      observer?.disconnect();
      chartRef.current?.remove();
      chartRef.current = null;
      candleSeries.current = null;
      lineSeries.current = null;
      lineMarkerPlugin.current = null;
      volumeSeries.current = null;
      overlaySeries.current = {};
      priceLines.current = [];
      markerPlugin.current = null;
      loadedKey.current = "";
      setReady(false);
    };
  }, []);

  // ---- candles + volume (full load on a new symbol/interval, incremental updates otherwise) ----
  useEffect(() => {
    const chart = chartRef.current;
    const cs = candleSeries.current;
    const ls = lineSeries.current;
    const vs = volumeSeries.current;
    if (!ready || !chart || !cs || !ls || !vs) return;

    if (loadedKey.current !== resetKey) {
      cs.setData(candles.map(shiftBar));
      ls.setData(candles.map((c) => shiftLine(c)));
      vs.setData(candles.map(volumeBar));
      loadedKey.current = resetKey;
      if (candles.length > 0) {
        const n = candles.length;
        chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 120), to: n + 4 });
      }
    } else {
      for (const c of candles) {
        if (c.time >= lastTime.current) {
          cs.update(shiftBar(c));
          ls.update(shiftLine(c));
          vs.update(volumeBar(c));
        }
      }
    }
    lastTime.current = candles.length ? candles[candles.length - 1].time : 0;
    applyLive();
  }, [ready, candles, resetKey, themeTick]);

  // ---- live price tick ----
  useEffect(() => {
    if (ready) applyLive();
  }, [ready, livePrice]);

  // ---- candlestick / line ----
  useEffect(() => {
    candleSeries.current?.applyOptions({ visible: type === "candles" });
    lineSeries.current?.applyOptions({ visible: type === "line" });
  }, [ready, type]);

  // ---- volume visibility ----
  useEffect(() => {
    volumeSeries.current?.applyOptions({ visible: overlays.volume && hasVolume(candles) });
  }, [ready, overlays.volume, candles]);

  // ---- indicator overlays ----
  useEffect(() => {
    const chart = chartRef.current;
    const lib = libRef.current;
    if (!ready || !chart || !lib) return;
    const store = overlaySeries.current;
    const bb = overlays.bollinger ? bollingerPoints(candles) : null;
    const wanted: Record<string, Point[]> = {};
    if (overlays.ema20) wanted.ema20 = emaPoints(candles, 20);
    if (overlays.ema50) wanted.ema50 = emaPoints(candles, 50);
    if (bb) Object.assign(wanted, { bbUpper: bb.upper, bbMid: bb.mid, bbLower: bb.lower });
    // VWAP restarts each session, so it is drawn as one line per session (no jump across the overnight gap)
    if (overlays.vwap && intraday) for (const s of vwapSessions(candles)) wanted[`vwap:${s.day}`] = s.points;

    for (const key of Object.keys(store)) {
      if (!(key in wanted)) {
        chart.removeSeries(store[key]);
        delete store[key];
      }
    }
    for (const [key, points] of Object.entries(wanted)) {
      if (!store[key]) {
        const style = OVERLAY_STYLE[key.startsWith("vwap:") ? "vwap" : key];
        store[key] = chart.addSeries(lib.LineSeries, {
          color: style.color, lineWidth: style.width, lineStyle: style.dashed ? lib.LineStyle.Dashed : lib.LineStyle.Solid,
          priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        });
      }
      store[key].setData(points.map(shiftPoint));
    }
  }, [ready, candles, intraday, overlays.ema20, overlays.ema50, overlays.vwap, overlays.bollinger]);

  // ---- position / order lines ----
  useEffect(() => {
    const cs = candleSeries.current;
    const ls = lineSeries.current;
    const lib = libRef.current;
    const p = palette.current;
    if (!ready || !cs || !ls || !lib || !p) return;
    // price lines belong to a series, so draw them on the one that is showing
    const active = type === "line" ? ls : cs;
    for (const l of priceLines.current) {
      cs.removePriceLine(l);
      ls.removePriceLine(l);
    }
    priceLines.current = lines.map((l) =>
      active.createPriceLine({ price: l.price, color: toneColor(p, l.tone), lineWidth: 1, lineStyle: lib.LineStyle.Dashed, axisLabelVisible: true, title: l.label })
    );

    // Make the price scale include the trade-plan levels (Entry / Stop / Target) so they are always on screen,
    // unless one is so far away (>8% from price) that including it would squash the candles.
    const plan = lines.filter((l) => l.id.startsWith("plan-")).map((l) => l.price);
    planRange.current = plan.length ? { min: Math.min(...plan), max: Math.max(...plan) } : null;
    const provider = (base: () => AutoscaleInfo | null): AutoscaleInfo | null => {
      const b = base();
      const r = planRange.current;
      const px = candlesRef.current[candlesRef.current.length - 1]?.close;
      if (!b || !b.priceRange || !r || !px) return b;
      if (Math.abs(r.min - px) / px > 0.08 || Math.abs(r.max - px) / px > 0.08) return b;
      return { ...b, priceRange: { minValue: Math.min(b.priceRange.minValue, r.min), maxValue: Math.max(b.priceRange.maxValue, r.max) } };
    };
    cs.applyOptions({ autoscaleInfoProvider: provider });
    ls.applyOptions({ autoscaleInfoProvider: provider });
  }, [ready, lines, type, themeTick]);

  // ---- trade markers ----
  useEffect(() => {
    const candlePlugin = markerPlugin.current;
    const linePlugin = lineMarkerPlugin.current;
    const p = palette.current;
    if (!ready || !candlePlugin || !linePlugin || !p) return;
    const plugin = type === "line" ? linePlugin : candlePlugin;
    (type === "line" ? candlePlugin : linePlugin).setMarkers([]);
    const placed = markers
      .map((m) => {
        const i = barIndexAtOrBefore(candles, m.time);
        return i < 0 ? null : { m, barTime: candles[i].time };
      })
      .filter((x): x is { m: ChartMarker; barTime: number } => x !== null)
      .sort((a, b) => a.barTime - b.barTime);
    plugin.setMarkers(
      placed.map(({ m, barTime }) => ({
        time: toChartTime(barTime) as UTCTimestamp,
        position: m.side === "BUY" ? ("belowBar" as const) : ("aboveBar" as const),
        shape: m.side === "BUY" ? ("arrowUp" as const) : ("arrowDown" as const),
        color: css(m.side === "BUY" ? p.buy : p.sell),
        text: m.text,
      }))
    );
  }, [ready, markers, candles, type, themeTick]);

  return <div ref={containerRef} className="h-full w-full" role="img" aria-label="Live price chart" />;
}
