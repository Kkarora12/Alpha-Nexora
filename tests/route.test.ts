import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/lib/quotesService", () => ({ getQuotesPayload: vi.fn() }));
import { getQuotesPayload } from "@/lib/quotesService";
import { GET } from "@/app/api/market/quotes/route";

const mocked = vi.mocked(getQuotesPayload);
const payload = (g: string) => ({ stocks: [], granularity: g, providersConfigured: [], scannedAt: "now" }) as never;
const call = (qs = "") => GET(new NextRequest(`http://localhost/api/market/quotes${qs}`));

beforeEach(() => mocked.mockReset());

describe("GET /api/market/quotes", () => {
  it.each([["", "1h"], ["?granularity=1h", "1h"], ["?granularity=5m", "5m"], ["?granularity=1d", "1h"], ["?granularity=%3Cscript%3E", "1h"], ["?granularity=", "1h"]])(
    "%j -> granularity %s (invalid values fall back safely)",
    async (qs, expected) => {
      mocked.mockImplementation(async (g) => payload(g));
      const res = await call(qs);
      expect(res.status).toBe(200);
      expect(mocked).toHaveBeenCalledWith(expected);
      expect((await res.json()).granularity).toBe(expected);
    }
  );

  it("is never cached by intermediaries", async () => {
    mocked.mockResolvedValue(payload("1h"));
    expect((await call()).headers.get("cache-control")).toBe("no-store");
  });

  it("returns a clean 500 (no stack trace) if the service throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocked.mockImplementationOnce(() => Promise.reject(new Error("secret internal detail")));
    const res = await call();
    expect(res.status).toBe(500);
    const body = await res.text();
    expect(body).not.toContain("secret internal detail");
    expect(JSON.parse(body)).toEqual({ error: "Failed to load market data" });
  });
});
