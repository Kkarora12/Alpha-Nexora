import { NextRequest, NextResponse } from "next/server";
import { Granularity, defaultGranularity } from "@/lib/granularity";
import { getQuotesPayload } from "@/lib/quotesService";

export const dynamic = "force-dynamic"; // never statically cache live prices
export const maxDuration = 30; // seconds: fetching ~230 instruments can take a while on a cold serverless function

// ---------------------------------------------------------------------------
// GET /api/market/quotes?granularity=1h|5m
//
// Returns the full Stock[] universe (211 NSE equities + 19 indices) at the
// requested candle granularity (defaults to "1h" if omitted or invalid).
// Each symbol is resolved through the provider chain in lib/providers/index.ts;
// symbols no provider can serve fall back to mock data at the same
// granularity instead of breaking the page. Fetching is concurrency-limited,
// cached for ~30s and de-duplicated -- see lib/quotesService.ts.
// ---------------------------------------------------------------------------

function parseGranularity(value: string | null): Granularity {
  return value === "5m" ? "5m" : value === "1h" ? "1h" : defaultGranularity();
}

export async function GET(request: NextRequest) {
  try {
    const granularity = parseGranularity(request.nextUrl.searchParams.get("granularity"));
    const payload = await getQuotesPayload(granularity);
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[quotes] failed to build quotes payload:", err);
    return NextResponse.json({ error: "Failed to load market data" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
