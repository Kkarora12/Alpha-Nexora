import { NextRequest, NextResponse } from "next/server";
import { getChart } from "@/lib/chart/chartService";
import { isChartInterval } from "@/lib/chart/intervals";

export const dynamic = "force-dynamic"; // live prices: never statically cache
export const maxDuration = 30;

// ---------------------------------------------------------------------------
// GET /api/market/chart?symbol=RELIANCE&interval=5m|15m|1h|1D
//
// Candles for ONE symbol at the requested interval. The symbol must be in the
// app's universe and the interval one of the supported values (anything else
// is rejected), so user input is never forwarded upstream as-is.
// ---------------------------------------------------------------------------

const headers = { "Cache-Control": "no-store" };

export async function GET(request: NextRequest) {
  const symbol = request.nextUrl.searchParams.get("symbol") ?? "";
  const interval = request.nextUrl.searchParams.get("interval") ?? "5m";

  if (!/^[A-Za-z0-9&_-]{1,30}$/.test(symbol)) return NextResponse.json({ error: "Invalid symbol" }, { status: 400, headers });
  if (!isChartInterval(interval)) return NextResponse.json({ error: "Invalid interval" }, { status: 400, headers });

  try {
    const payload = await getChart(symbol, interval);
    if (!payload) return NextResponse.json({ error: "Unknown symbol" }, { status: 404, headers });
    return NextResponse.json(payload, { headers });
  } catch (err) {
    console.error("[chart] failed:", err);
    return NextResponse.json({ error: "Failed to load chart data" }, { status: 500, headers });
  }
}
