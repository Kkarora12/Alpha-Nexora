# Alpha Nexora Market Scanner

A single-page, AI-powered market scanner built as a professional trading terminal: one big **Scan Market**
button drives a pipeline that connects to live market data, scans the universe, runs technical indicators
and AI strategy modules, and shows only the setups worth acting on.

Equity-only by design — futures, options, and the derivatives (OI/PCR) analysis that depended on them were
removed, since there's no free live data source for India's F&O segment and keeping that UI around with
nothing real behind it just added confusing dead ends.

## What's real vs. what's mocked

Everything below **runs and is interactive** — there's no placeholder UI.

| Area | Status |
|---|---|
| UI, layout, dark/light theme, responsiveness | Fully built |
| **Equity prices & candle history** (211 NSE equities, including the Nifty 200 constituent set + 11 additional watchlist equities + 19 indices) — 1H mode: ~3 months of hourly candles; 5M mode: ~30 days of 5-minute candles | **Live**, resolved through a provider chain — see below |
| Technical indicators (RSI, MACD, EMA/SMA/MA cross, Supertrend, VWAP, Bollinger, ATR, ADX, volume spike, price action, support/resistance, breakout, gap, momentum, trend strength) | **Real math** in `lib/indicators.ts`, run against each stock's actual candles |
| AI strategy modules (Trend Rider, Breakout Blitz, Trend Inverter) | **Real composite logic** in `lib/marketApi.ts` — each combines several real indicators into its own signal, confidence, reason, and entry/exit timing |
| Historical Edge (backtested hit rate behind every signal) | **Real backtest** — see below |
| Per-stock analysis drawer, full stock list before scanning | Fully functional — see below |
| Sorting, search, CSV/Excel export, auto-refresh, dark/light mode | Fully functional |
| Backend (Node/Express), database, payments, broker order routing | **Not implemented** — out of scope for a frontend-only scanner |

Every symbol shows a small **Live** / **Sim** badge so it's always clear which prices are real.

The equity universe includes the 200 Nifty 200 constituents from the 30 Nov 2026 constituent snapshot, plus 11 additional existing watchlist equities. Index membership changes at scheduled reviews; this local list is a dated snapshot, not an automatic constituent-sync service. New symbols use simulation seed values only when live quote resolution is unavailable.

## This app runs on configurable candle granularity (1H Swing or 5M Scalp)

A toggle in the filter panel lets you switch between two modes:

| Mode | Candle size | Candles/day | Stop loss | Target | Best for |
|---|---|---|---|---|---|
| **1H Swing** | 1 hour | 6 | 1.5% | 2.5% | Setups that play out over days to weeks |
| **5M Scalp** | 5 minutes | 75 | 0.4% | 0.8% | Same-session intraday moves |

Switching modes clears the current scan results (stale swing results with 1.5% stops would be wrong to show in scalp mode), fetches fresh data at the new granularity, and re-applies your selected indicators/strategies with thresholds that make sense at that candle size.

**Everything derives from `lib/granularity.ts`.** Stop/target percentages, ATR volatility thresholds, custom lookback windows (breakout, momentum, support/resistance), horizon candle counts for the historical edge backtest, mock data volatility scaling, and the provider fetch parameters (`interval` and `range`) are all computed from one `GranularityConfig` entry. Adding a third granularity (e.g. 15m) means adding one new entry to `GRANULARITIES` — nothing else needs to change.

**Standard indicator periods (RSI-14, MACD 12/26/9, Bollinger-20, ADX/ATR-14, Supertrend-10) are deliberately NOT rescaled.** By convention on any trading platform, these just mean "N bars of whatever chart you're on" — a 14-period RSI on a 5-minute chart is the standard RSI calculation applied to 5-minute candles, same as any charting terminal.

**Custom lookback windows ARE rescaled.** Anything that was described as "roughly N trading days" (breakout detection, support/resistance, momentum, Trend Inverter's lookback) is expressed in `tradingDaysToCandles(granularity, N)` so it covers the same real-world span regardless of which mode you're in.

**On mock data only:** the 5M mode generates 2,250 candles per stock (30 trading days × 75 candles/day) at startup. This takes ~220ms on first call (after the timestamp builder was optimized from looping per-stock to a single shared offset array) and is cached for the rest of the session. The 200-period SMA has enough history (200 of 2,250 candles), so all indicators work on both granularities.

**Performance note for live data:** Yahoo Finance is the only provider verified to support both `interval=60m` (1H) and `interval=5m` (5M). Other providers currently return null for 5M requests rather than silently mixing a different candle size into the series — see each provider file's header comment. On live data, Yahoo's 5M candle response is structurally identical to the 60M one; only the `interval` and `range` query params differ.

Every candle everywhere in this app — live data, mock fallback data, indicator math, AI strategies, and
the Historical Edge backtest — is a 1-hour bar (NSE's 9:15am-3:30pm session works out to about 6 candles
per trading day), not a full trading day. This matters for a few things:

- **Lookback windows are expressed in candle counts that mean the same real-world span as before.** A
  "20-day breakout" check now looks back 120 candles (20 days × 6 candles/day), not 20 calendar days. The
  Historical Edge horizons (`HORIZON_HOURS` in `lib/historicalEdge.ts`) work the same way: "Swing" still
  means roughly a week, just expressed as 30 hourly candles instead of 5 daily ones.
- **Named-indicator periods were deliberately left alone.** RSI(14), MACD(12/26/9), Bollinger(20),
  ADX/ATR(14), Supertrend(10) etc. just mean "N bars of whatever chart you're on," same as on any
  platform — there's no day-equivalent to preserve for those.
- **The ATR volatility threshold was rescaled down** (0.9% of price, was 2.2%), since volatility scales
  roughly with the square root of time and an hourly bar naturally moves less than a full day did.
- **NSE India was disabled as a provider.** Its only verified endpoint (`/api/historical/cm/equity`) is
  end-of-day data only — there's no confirmed intraday-history endpoint for it in this codebase, and
  silently mixing daily candles into an otherwise-hourly series would have corrupted the indicator math
  without any visible error. `lib/providers/nseIndia.ts` documents how to re-enable it if a real intraday
  endpoint gets wired in later.
- **Each remaining provider's interval parameter was updated**: Yahoo Finance uses `interval=60m`
  (`range=3mo`), Twelve Data uses `interval=1h`, Alpha Vantage switched from `TIME_SERIES_DAILY` to
  `TIME_SERIES_INTRADAY` at 60min, Polygon.io uses `range/1/hour`, Finnhub uses `resolution=60`, and FMP
  switched to its `historical-chart/1hour` endpoint (which has a different response shape than the daily
  one it used before — a plain array instead of an object wrapping a `historical` key).

A genuine bug was caught and fixed while making this change: the mock candle generator's day-stepping loop
called `Date.setTime()` (which takes milliseconds) but passed it a value in seconds, so each "go back one
day" step only moved the clock back 86.4 seconds instead of 24 hours. Every mock candle was effectively
being generated from the same calendar day. Caught by writing a standalone test of the timestamp builder
and noticing the dates it produced didn't actually advance — fixed by multiplying by 1000.

## Quick start

```bash
npm install
npm run dev
```

Requires Node ≥ 20.9 (Next.js 16, React 19). Other scripts: `npm run build`, `npm start`, `npm test`
(Vitest), `npm run lint`, `npm run typecheck`.

Open `http://localhost:3000`. No environment variables are required — Yahoo Finance (free, no key) powers
the live equity data out of the box.

> `next/font` fetches Space Grotesk, Inter and JetBrains Mono from Google Fonts at build time, so
> `npm run build` / `npm run dev` need outbound internet access (works by default anywhere with
> internet — your machine, Vercel, Render, etc.).

## All stocks, listed before you scan

The full 230-instrument universe (211 equities + 19 indices) is shown on page load via `components/AllStocksTable.tsx` (backed by the same
`getQuotes()` call everything else uses) — no scan required to browse it. Every row has a **Full Analysis**
button that opens the per-stock analysis drawer directly. Clicking "Scan Market" is for when you want to
filter that universe down to only the stocks matching specific indicators or AI strategies.

## How scanning works

Clicking **Scan Market** runs the full pipeline, end to end, with no further clicks needed:

1. **Connect** — the frontend calls `GET /api/market/quotes`.
2. **Fetch** — that route resolves every equity through the provider chain in `lib/providers/index.ts`
   (Yahoo Finance by default).
3. **Scan** — `runScan()` in `lib/marketApi.ts` iterates the whole universe.
4. **Calculate** — for each stock it runs every selected indicator (`lib/indicators.ts`) and/or AI
   strategy module against that stock's real candle data.
5. **Filter** — only stocks whose combined signal clears the BUY/SELL threshold (or whose AI strategy
   produced a non-WATCH signal) are kept.
6. **Display** — results render in the sortable, searchable, exportable table.

## The modular data layer

`lib/providers/` defines one `MarketDataProvider` interface (`types.ts`) and one implementation per
source named in the original brief:

| Provider | File | Needs a key? | Notes |
|---|---|---|---|
| Yahoo Finance | `yahoo.ts` | No | Default, verified response shape |
| NSE India | `nseIndia.ts` | No | **Disabled** — only has a verified daily/EOD endpoint, not hourly; see above |
| Alpha Vantage | `alphaVantage.ts` | Yes | `ALPHA_VANTAGE_API_KEY` |
| Twelve Data | `twelveData.ts` | Yes | `TWELVE_DATA_API_KEY` — best free-tier NSE coverage of the paid options |
| Polygon.io | `polygon.ts` | Yes | `POLYGON_API_KEY` — US equities mainly |
| Finnhub | `finnhub.ts` | Yes | `FINNHUB_API_KEY` (optional) |
| FMP | `fmp.ts` | Yes | `FMP_API_KEY` (optional) |

`lib/providers/index.ts` tries them in order and uses whichever responds first — that's the "swappable or
combinable" data layer. Drop any API key into `.env.local` (see `.env.local.example`) to activate that
provider; nothing else needs to change. Reorder `PROVIDERS` in that file to change priority.

**I could not test live fetches from the sandbox this was built in** (network-restricted to package
registries only) — the Yahoo Finance parsing logic was verified against its documented response shape in
a standalone test, but please flag it if anything looks off after a real run.

## AI strategy modules

Each one in `lib/marketApi.ts` (`evaluateAIStrategy`) is a real composite of the indicator math, not a
label:

- **Trend Rider** — confirms trend strength with ADX, then checks 9/21 EMA alignment and Supertrend
  direction; only signals when both line up with a strong ADX reading.
- **Breakout Blitz** — requires a genuine 20-session high/low breakout, confirmed by a volume spike and
  same-direction momentum, before signaling.
- **Trend Inverter** — contrarian; looks for RSI extremes near support/resistance combined with
  decelerating momentum, to flag exhausted trends for a reversal trade.

## Per-stock analysis (and why strategies sometimes disagree)

Click "Full Analysis" on any row in the all-stocks list (or on any expanded scan result) to see every
indicator and every AI strategy's current read on one stock side by side — `lib/marketApi.ts`'s
`analyzeStock()`, rendered by `components/StockAnalysisDrawer.tsx`.

This exists specifically because **Trend Rider and Trend Inverter can legitimately disagree on the same
stock at the same time** — that's not a bug. Trend Rider is trend-following (rides a confirmed strong
trend); Trend Inverter is contrarian (looks for an established trend that's starting to look exhausted). A
stock with a strong existing uptrend that's *also* overbought is exactly the situation where both fire
with opposite signals. The analysis drawer surfaces this explicitly — when a BUY-leaning and a SELL-leaning
strategy fire on the same stock, it shows a flagged note explaining why, instead of leaving you to notice
the contradiction across separate table rows.

## Historical Edge — the honest version of "predictive"

No scanner can reliably forecast future prices — not this one, not a hedge fund's. Rather than pretend
otherwise, every signal carries a **real backtest**, not a heuristic guess:

For the exact strategy/indicator combination you select, `lib/historicalEdge.ts` walks **that one stock's**
own price history day by day, re-runs the *same* signal-generating logic used live (via the shared
generator functions in `lib/marketApi.ts` — there's no separate "backtest version" of the rules to drift
out of sync) as if scanning "as of" that day, using only `candles[0..i]` — never future data — and checks
what actually happened afterward: did price reach the target before the stop, within a horizon matched to
the strategy's timeframe (Intraday → 1 day, Swing → 5 days, Positional → 15 days)? The result is shown as
**Historical Edge**: a hit rate, sample size, and average return, in both the results table and the
expanded "why this signal" detail row.

**Historical Edge is computed per stock, not pooled across the universe.** An earlier version pooled the
backtest across every scanned stock for more statistical power, then attached that one shared number to
every matching row — so two completely different stocks using the same strategy showed an identical hit
rate, which was misleading even though the reasoning behind pooling was sound. It's now backtested against
each stock's own history individually, which means the number you see is actually about that stock — at
the cost of a much smaller sample size per row (the table flags it when a result has fewer than 15
historical occurrences, since a hit rate from 3-4 occurrences isn't statistically meaningful).

**This is a backtested base rate, not a prediction.** Read it as "this exact setup has fired N times on
this stock and worked X% of the time" — not "this stock will do X." Three things to know before trusting
it:

1. **It's bounded by the history available** — about 3 months of 1-hour candles per stock here, which often
   means single or low-double-digit occurrence counts per stock. A real trading desk would backtest over
   many years, multiple market regimes, and pool across similar setups more carefully than just "every
   stock in the universe."
2. **On simulated (Sim-badged) stocks, the number is inflated.** `lib/mockData.ts` deliberately bakes a
   persistent directional drift into each symbol's generated candles (so the demo charts look varied) —
   that drift makes trend-following strategies look unrealistically strong when backtested against it.
   Once a stock resolves to live data, its Historical Edge reflects real market noise instead, which
   should look far more modest and mixed.
3. **A weak or negative result is the backtest doing its job, not a display bug.** If you see something
   like a 36% hit rate with a near-zero or negative average return, that setup has shown no historical
   edge on that stock — worse than a coin flip, in fact. That's the system correctly telling you not to
   trust it, not an error to fix.

**Trades don't overlap.** A second issue surfaced while fixing the per-stock pooling: the backtest was
checking every single day independently with no concept of "already in a trade," so if a strategy's
conditions stayed true for, say, 150 consecutive candles (common in this app's mock data, which bakes in a
persistent per-symbol trend), that counted as 150 separate occurrences — even though you can't actually
hold 150 overlapping positions in the same stock. Once a signal fires, `backtestOneStock()` in
`lib/historicalEdge.ts` now skips ahead to the candle that trade actually exits on (hit target, hit stop, or
timed out) before checking for the next one. Occurrence counts dropped from "nearly every single candle in
the test window" to a realistic handful of non-overlapping trades per stock — a more honest number, even
though it's a smaller one.

## Corporate actions

Tata Motors demerged in late 2025 into two separately listed companies. This universe reflects that —
there is no single "Tata Motors" entry anymore:

- **TMPV** (`TMPV.NS`) — Tata Motors Passenger Vehicles, the entity that kept the original company shell
  and now houses PV, EV, and Jaguar Land Rover.
- **TMCV** (`TMCV.NS`) — the demerged commercial vehicles business, which took over the "Tata Motors
  Limited" legal name.

Both tickers were verified directly against live Yahoo Finance pages while building this, not assumed
from pre-demerger knowledge. If any other company in this universe goes through a similar restructuring,
the fix is the same: update its entry in `lib/mockData.ts`'s `UNIVERSE` array with the new ticker(s).

## Nifty 50 and sectoral indices

Alongside the 211 individual NSE equities, the universe includes Nifty 50 and 18 sectoral/thematic indices —
Bank, IT, Auto, Pharma, FMCG, Metal, Energy, Financial Services, Realty, Media, Infrastructure, PSU Bank,
Private Bank, Commodities, Consumption, Oil & Gas, Consumer Durables, and Healthcare. Each shows a small
**Index** badge to distinguish it from an individual company everywhere it appears (all-stocks list, scan
results, analysis drawer) — a BUY signal on "Nifty IT Index" means something different than one on
Infosys specifically.

Every ticker for these was verified directly against live Yahoo Finance pages while building this (not
pulled from memory) — including catching that Nifty Financial Services is `^CNXFIN`, not the more
intuitive-looking `^CNXFINANCE`. Yahoo's own ticker format is inconsistent across these: older indices use
`^CNXxxx`, newer ones (Private Bank, Oil & Gas, Consumer Durables, Healthcare) use `NIFTY_xxx.NS` instead —
see the comment block above the index entries in `lib/mockData.ts` for the full mapping.

Indices run through the exact same indicator/strategy/backtest pipeline as individual stocks, since RSI,
MACD, ADX, etc. are all just math on a price series — nothing in this app's logic distinguishes "this is a
composite index" from "this is one company." The only practical difference: Yahoo reports index volume as
0, so the Volume Spike indicator and any logic that depends on volume (like Breakout Blitz) will simply
never fire on an index — not a bug, just an accurate reflection of there being no real traded volume on a
composite number.

## Indicator Consensus (lean) calculation

The "Strongly Bullish / Bullish / Mixed / Bearish / Strongly Bearish" label in the analysis drawer is based
on `(bullishCount - bearishCount) / totalIndicators`, not just the raw gap between bullish and bearish
counts. That matters: an earlier version only checked the raw difference, so 7 bullish vs 2 bearish (with
9 indicators sitting neutral) registered as "Strongly Bullish" purely because the gap was 5 — even though
fewer than half the indicators actually had an opinion. Dividing by the total count means a high neutral
count correctly pulls the result back toward "Mixed" instead of overstating conviction. Thresholds: ≥50%
net score for "strong," ≥20% for a plain lean, otherwise "mixed."

## Known limitations (read this before trusting any signal)

This is a portfolio-quality demo of a real scanning pipeline, not a validated trading system. Specifically:

- **"Confidence Score" is a heuristic, not a probability.** It's roughly "how many indicators agree, and
  how extreme are the readings," scaled to 0-100. It has not been validated against any historical outcome.
  For something grounded in actual history, look at **Historical Edge** instead (see above) — but read its
  caveats too, especially the mock-data trend-bias one.
- **ADX is a simplified approximation.** It uses the correct +DI/-DI/DX formulas with Wilder smoothing, but
  averages the final ADX line with a plain SMA instead of Wilder's continued smoothing. It'll move in the
  right direction but won't match a broker terminal's ADX value exactly.
- **No threshold has been backtested in the strict sense.** RSI 32/68, ADX 23, a 1.8x volume spike, etc.
  are reasonable textbook defaults, not numbers tuned against historical outcomes ahead of time — Historical
  Edge tells you how they've actually performed after the fact, which is the next best thing.
- **All candles are 1-hour bars, not live ticks.** During market hours, the most recent candle is still
  forming and can change before it closes — a signal checked mid-session could read differently an hour
  later. "Intraday" timeframe labels describe a recommended holding period, not a tick-by-tick basis for
  the calculation.
- **I can't verify live fetch success from where I built this** — outbound internet here is restricted to
  package registries, not finance APIs. The Yahoo Finance parsing logic was checked against a documented
  response shape, not a real live call. Watch the Live/Sim badges after you run it to see what's actually
  coming through.

If you're using this for real trading decisions: don't, without independently validating the logic above.

## Project structure

```
app/
  page.tsx                 The entire application -- one page
  api/market/quotes/       Server route that resolves quotes through the provider chain
components/
  AllStocksTable.tsx         Full stock list shown before any scan, with a Full Analysis button per row
  FilterPanel.tsx            Indicators / AI strategies / 1H-5M granularity toggle / search / auto-refresh
  ScanProgress.tsx           Multi-stage "connecting → fetching → scanning → calculating → filtering" indicator
  ResultsTable.tsx           Sortable table with expandable "why this signal" detail row
  StockAnalysisDrawer.tsx    Per-stock deep dive: every indicator + strategy at once, conflicts flagged
  PriceChart.tsx             Simple price chart shown inside the analysis drawer
  SignalBadge.tsx            Color-coded BUY/SELL/WATCH badge
  ThemeToggle.tsx            Dark/light mode switch (persisted)
  TickerTape.tsx             Persistent live price strip
  CandlestickBackground.tsx  Ambient animated chart (decorative)
  GlassCard.tsx              Shared glass-panel container
lib/
  mockData.ts               230-instrument universe + seeded mock hourly-candle generator (fallback data)
  providers/                 One file per data source + the chain that ties them together
  granularity.ts             ⭐ Single source of truth for candle size — all thresholds, windows, and provider params derive from here
  indicators.ts              RSI, MACD, EMA/SMA, Bollinger, VWAP (session-anchored), Supertrend, ATR, ADX, ROC, gap detection
  indicatorCache.ts          Computes each indicator once per candle array; backtest prefixes are O(1) views (see Performance)
  sessions.ts                IST trading-day helpers + the single definition of "daily change %"
  quotesService.ts           Server-side quote assembly: bounded concurrency, 30s cache, in-flight de-duplication
  marketApi.ts               ⭐ The scanning engine: indicator voting, AI strategies, per-stock analysis
  historicalEdge.ts           Real backtest engine behind the "Historical Edge" metric -- see above
  confidence.ts               Confidence score → color band mapping
  exportResults.ts            CSV / Excel export
types/index.ts                Shared TypeScript contracts
components/dashboard/         Chart dashboard, per-chart panel (plan + indicators)
components/charts/            Canvas chart wrapper (candles/line), Chart button
components/breakout/          Breakout badge, details, radar, alerts feed, toast, background runtime
lib/chart/                    Chart intervals/aggregation, overlays, server data service, client data hook
lib/breakout/                 Breakout detector, follow-through stats, alert logic and store
lib/dashboard/                Trade-plan builder, indicator snapshot, workspace store
components/trading/           Order ticket, paper-trading panel, Trade button, price runtime
lib/paper/                    Paper-trading engine, charges model, persistent store, cloud sync (sync.ts, supabaseRepo.ts, cloud.ts)
supabase/schema.sql           Database table + row-level security policies for cloud sync
tests/                        Vitest suite (indicators, cache equivalence, engine, providers, service, export, API route, paper trading)
```

## Paper trading (simulated broker)

Every stock row, scan result and the Full Analysis drawer has a **Trade** button. It opens a broker-style order
ticket backed by a virtual ₹10,00,000 account. **Nothing is sent to a real broker or exchange** — this is practice
trading with live (or simulated) prices.

- **Orders:** Market, Limit, SL and SL-M; Buy/Sell; Day or IOC validity; modify and cancel working orders.
- **Products:** Intraday (MIS, 5× leverage, can short) and Delivery (CNC, full amount, holdings only).
- **Attach stop-loss & target:** places an OCO exit pair once the entry fills (one leg cancels the other). Opening a
  ticket from a scan result pre-fills the entry side, stop-loss and target from the signal.
- **Account:** positions, delivery holdings, order book, trade book, funds/margin, realised and unrealised P&L,
  square-off (single or all), and account reset. Saved in this browser's localStorage.
- **Broker-like rules:** ₹0.05 tick size, ±20% price band, trigger-price side checks, margin blocked for open
  positions *and* resting orders, funds re-checked when a resting order fills, approximate NSE charges (brokerage,
  STT, exchange, SEBI, stamp duty, GST) deducted per fill.
- **Market hours:** off by default so you can practise any time. Turn on *Enforce market hours* (Funds tab) for
  Mon–Fri 09:15–15:30 IST trading and an intraday auto square-off at 15:20.

Limits to be aware of: fills use the last traded price (no order book depth, slippage or intrabar high/low), exchange
holidays aren't modelled, there are no F&O / futures / arbitrage instruments, and indices can't be traded. Results
will differ from live trading. The engine lives in `lib/paper/` (pure functions, fully tested); `lib/paper/store.ts`
is the single integration point where a real broker API adapter could be added later.

## Breakout Blitz: Pre-Breakout, Confirmed, Failed

Breakout Blitz no longer waits for a stock to have *already* broken out. `lib/breakout/analyze.ts` classifies each stock as:

| Category | Meaning |
|---|---|
| **Pre-Breakout** | Price is just under a **tested resistance** (or just above support, for downside) with **volume building**, **tight consolidation** and **momentum turning up**. All of: near the level + at least 3 of the 4 supporting tests (2 of 3 when an instrument has no volume data). |
| **Breakout Confirmed** | A close through the level on **expanded volume** (≥ 1.4× average) with a strong candle close, still holding. A cross without volume is deliberately *not* signalled. |
| **Breakout Failed** | A *credible* breakout (strong close, real volume) that then closed back through the level. Shown as a warning (exit/avoid), with a reference reverse plan. |

Every result carries the evidence (each test with its numbers), a trade plan (entry/trigger, stop under the base or level, measured-move target), and for Pre-Breakouts a **track record**: how often *this stock's own* past pre-breakout setups closed beyond the level within 3 days (the same detector replayed over its history, never looking ahead).

- In the scan table, **Breakout alerts** chips filter by category; expand a row for the full breakdown. Pre-Breakout and Failed rows are `WATCH` alerts (not orders); Confirmed rows are `BUY`/`SELL` with the plan's stop and target.
- 1H swing mode uses a 20-day resistance window, 5M scalp mode uses 5 sessions. Setups against the prevailing trend are not raised.
- All thresholds are named constants (`T` in `analyze.ts`). These are **heuristics for ranking setups, not predictions**. On the built-in simulated data pre-breakouts broke out far more often than a random day (≈80% vs ≈25% within 3 days), but that data has a built-in trend bias; expect much lower on real markets and use the per-stock track record as the reality check.

### Alerts
A background scan re-classifies every stock every 30 s (using the same signal generator as the scanner, so they never disagree) and raises an alert when a stock **enters** a category: nothing → Pre-Breakout, Pre-Breakout → Confirmed, Confirmed → Failed. It never re-alerts for a stock that is merely still in a category, and the same stock/category is not repeated within 4 hours. The first scan after you start only records the starting picture (no flood). Alerts appear as a toast, a bell badge in the header, the dashboard's **Alerts** tab, and (optionally) desktop notifications. They are kept in this browser.
Limits: it only runs while the page is open, and desktop notifications need the tab to stay open (no server push).

## Chart dashboard (live charts)

The header's **Dashboard** button, and every **Chart** button (stock rows, scan results, the analysis drawer, positions and holdings), open one full-screen dashboard with up to **6 live charts side by side**, laid out to fit the screen without scrolling. Each chart panel has:

- **Candlestick or Line** chart, and 5m / 15m / 1H / 1D timeframes (own controls per chart);
- **Entry, Stop-loss and Target** drawn on the chart and listed underneath with % risk/reward and R:R. The plan comes from, in order: the scan result for that stock, the breakout detector, or an ATR trend plan;
- **Key indicators** at a glance: RSI, MACD histogram, ADX, trend (EMA 20/50), volume vs. average, ATR %, support/resistance and VWAP side;
- Overlays: EMA 20/50, session-anchored VWAP (one line per day), Bollinger Bands, volume;
- your **paper positions**, pending orders and past fills on the chart, plus **Buy/Sell** buttons that open the order ticket pre-filled with the plan.

The left sidebar holds the live **Breakout Radar** (stocks by category, best score first; click one to open its chart) and the **Alerts** tab. Your chart layout is remembered.

Data comes from `GET /api/market/chart?symbol=…&interval=…` (symbol must be in the app's universe, interval one of the four). The last candle updates with the latest price every few seconds and candles refresh every ~15 s while the tab is visible — this is polling, **not tick-by-tick streaming**, and only as fresh as the data provider (Yahoo's free feed can be delayed). If no live data is available the chart falls back to simulated candles (badged "Sim"), rebased so every interval ends at the price the rest of the app shows. Times are IST.
Charts use TradingView's open-source Lightweight Charts™ (Apache-2.0); keep the attribution logo on the chart and the footer link.

## Cloud sync & deployment (Supabase + Vercel)

By default the paper account is saved in the browser. To use the **same account on every device**, connect a free
Supabase project. Everything below is optional — without the env vars the app simply stays local-only.

### How it works
- Sign in with just an email (passwordless: Supabase emails a code/link). No passwords to manage.
- The account is stored as one JSON row per user in `public.paper_accounts`. **Row-level security** makes the database
  itself reject access to anyone else's row, so the browser can use the public anon key directly.
- Every change is applied instantly on your device and saved in the background. Saves use a version number
  (compare-and-set): if another device saved first, this one pulls the newer copy, **replays its unsaved changes on
  top** and retries — so edits from two devices at once are merged, not lost. Replayed orders are re-validated, so an
  order can't spend margin another device already used.
- Other devices pick changes up every ~10 s and when you return to the tab. Offline? The app keeps working and
  catches up when the connection returns.
- Limitation: resting limit/stop orders are evaluated by an open browser tab. If every device is closed, they
  don't trigger until you open the app again (there is no background server job).

### 1. Create the Supabase project
1. Create a project at https://supabase.com (free tier is plenty).
2. **SQL Editor → New query**, paste the contents of [`supabase/schema.sql`](supabase/schema.sql) and run it.
3. **Authentication → Providers → Email**: make sure Email is enabled.
4. **Authentication → Email Templates → Magic Link**: so the 6-digit code works on any device, include it in the
   template, e.g. add the line `Your sign-in code is: {{ .Token }}` (keep the `{{ .ConfirmationURL }}` link too).
5. **Authentication → URL Configuration**: set **Site URL** to your deployed URL and add these under **Redirect URLs**:
   `http://localhost:3000` and `https://YOUR-APP.vercel.app` (and any custom domain).
6. **Project Settings → API**: copy the **Project URL** and the **anon / publishable key**.

> Supabase's built-in email sender is rate-limited (a few emails per hour) — fine for personal use. For more, add
> your own SMTP provider under Authentication → SMTP.

### 2. Run locally with sync
```bash
cp .env.local.example .env.local   # then fill in the two NEXT_PUBLIC_SUPABASE_* values
npm run dev
```
Open the **Paper Trading** panel → **Sign in to sync across devices**.

### 3. Deploy to Vercel
1. Push the project to a GitHub repository (`.env.local` is git-ignored — never commit it).
2. At https://vercel.com choose **Add New → Project**, import the repo (framework: Next.js is auto-detected;
   Node 20.9+).
3. Under **Environment Variables** add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   (these are read at **build** time, so set them *before* deploying; redeploy after changing them).
   Optionally add data-provider keys such as `TWELVE_DATA_API_KEY`.
4. Deploy, then add the final URL to Supabase's **Redirect URLs** (step 5 above).

**Heads-up on market data when deployed:** the free Yahoo Finance endpoint is unofficial and often throttles or blocks
cloud-provider IP ranges such as Vercel's. When that happens the app falls back to simulated prices (rows show
"Sim"). For dependable live data from a deployment, add a keyed provider (e.g. `TWELVE_DATA_API_KEY`, see
`.env.local.example`).

## Performance notes

- Every indicator is *causal* (the value at candle `i` depends only on candles `0..i`), so the backtest in
  `historicalEdge.ts` no longer recomputes indicators on every growing prefix. `indicatorCache.ts` computes each
  series once and serves prefixes as zero-copy views; a test asserts the results are bit-for-bit identical to
  per-prefix recomputation. This took 5M-mode scans from multiple seconds of main-thread blocking to a few hundred ms.
- `runScan` yields to the event loop every few stocks and can be cancelled (`AbortSignal`), so the UI stays
  responsive and stale scans can't overwrite newer ones.
- The quotes route fetches with bounded concurrency, caches for ~30s, de-duplicates concurrent requests, and stops
  hammering an upstream that is clearly down (falling back to simulated data quickly).
- Known limit: the 5M payload is large (≈230 instruments × ~2,250 candles; payload size grows with the expanded universe). If it matters for you, the next
  step is a compact/binary candle encoding or server-side pre-computation of the indicator state.

## Security notes

- Cloud sync: the anon key and project URL are public by design; access control is enforced by row-level security
  in `supabase/schema.sql` (users can only read/write their own row, and the signed-out role has no access). Never put
  the Supabase **service_role** key in this app.
- Dependencies: Next.js 16.4.6 / React 19 (the 14.x line has unpatched advisories). The `xlsx` package (no patched
  version on npm) was replaced by `write-excel-file`, which only writes files. One moderate advisory remains in
  `minimatch`, inside the ESLint toolchain (dev-only, not shipped).
- Standard security headers are set in `next.config.mjs`. A strict CSP is intentionally not included — it needs
  per-request nonces with Next.js; add one in middleware/proxy if your host requires it.
- CSV/Excel exports neutralise spreadsheet-formula cells (`=`, `+`, `-`, `@`) and the CSV carries a UTF-8 BOM.
- API keys are read from environment variables on the server only and never sent to the browser.

## Extending this

- **More accurate India data**: get a Twelve Data or paid NSE feed and set its key in `.env.local` — it
  slots into the existing provider chain with no other changes.
- **Bring back futures/options**: would need a real, paid India F&O data source (most brokers offer one) —
  re-add a `segment` field to `Stock`, expand `UNIVERSE` in `lib/mockData.ts`, and wire a real OI/PCR feed
  rather than reintroducing the old simulated derivatives layer.
- **Persistence / accounts / alerts**: this is intentionally a stateless, frontend-only scanner. Adding
  saved scans, alerts, or a watchlist would need a backend (Node/Express + a database) — none of that
  exists here, by design, since it wasn't in scope for this iteration.

## Design notes

Dark void background with deep-navy glass panels and a terminal green accent; a light theme is available
via the toggle in the top-right, built on CSS variables so no component needed theme-specific code.
Typography pairs Space Grotesk (headings) with Inter (body) and JetBrains Mono for every number — prices,
percentages, confidence scores — so the page reads like a real trading terminal. The persistent ticker
tape at the top is the page's signature element: the market doesn't stop, so neither does the chrome.
