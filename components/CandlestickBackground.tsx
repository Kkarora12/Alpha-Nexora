"use client";

import { useEffect, useRef } from "react";

// Ambient, continuously-growing candlestick tape drawn on canvas. Purely
// decorative -- not driven by mockData so the hero never waits on data.
export default function CandlestickBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    type Candle = { open: number; close: number; high: number; low: number };
    let candles: Candle[] = [];
    let price = 100;
    const candleWidth = 14;

    function resize() {
      const rect = canvas!.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      canvas!.width = width * dpr;
      canvas!.height = height * dpr;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.ceil(width / candleWidth) + 4;
      candles = [];
      price = 100;
      for (let i = 0; i < count; i++) candles.push(nextCandle());
      draw(); // resizing a canvas clears it -- repaint immediately (also needed when animation is reduced)
    }

    function nextCandle(): Candle {
      const open = price;
      const drift = (Math.random() - 0.46) * 2.2;
      const close = Math.max(open + drift, 30);
      const high = Math.max(open, close) + Math.random() * 1.6;
      const low = Math.min(open, close) - Math.random() * 1.6;
      price = close;
      return { open, close, high, low };
    }

    function draw() {
      ctx!.clearRect(0, 0, width, height);
      const allVals = candles.flatMap((c) => [c.high, c.low]);
      const max = Math.max(...allVals);
      const min = Math.min(...allVals);
      const range = max - min || 1;
      const pad = height * 0.12;

      const scaleY = (v: number) => height - pad - ((v - min) / range) * (height - pad * 2);

      candles.forEach((c, i) => {
        const x = i * candleWidth + 10;
        const bullish = c.close >= c.open;
        ctx!.strokeStyle = bullish ? "rgba(0,229,138,0.55)" : "rgba(255,71,87,0.45)";
        ctx!.fillStyle = bullish ? "rgba(0,229,138,0.22)" : "rgba(255,71,87,0.16)";
        ctx!.lineWidth = 1;

        ctx!.beginPath();
        ctx!.moveTo(x + candleWidth / 2, scaleY(c.high));
        ctx!.lineTo(x + candleWidth / 2, scaleY(c.low));
        ctx!.stroke();

        const top = scaleY(Math.max(c.open, c.close));
        const bodyHeight = Math.max(Math.abs(scaleY(c.open) - scaleY(c.close)), 1.5);
        ctx!.fillRect(x + 2, top, candleWidth - 4, bodyHeight);
        ctx!.strokeRect(x + 2, top, candleWidth - 4, bodyHeight);
      });
    }

    // One tick every 1.4s is all the animation needs; a timer is far cheaper than a
    // 60fps requestAnimationFrame loop that mostly does nothing.
    let timer: ReturnType<typeof setInterval> | null = null;
    function tick() {
      if (document.hidden) return;
      candles.shift();
      candles.push(nextCandle());
      draw();
    }

    resize();
    if (!reduceMotion) timer = setInterval(tick, 1400);
    window.addEventListener("resize", resize);

    return () => {
      if (timer) clearInterval(timer);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="h-full w-full" aria-hidden="true" />;
}
