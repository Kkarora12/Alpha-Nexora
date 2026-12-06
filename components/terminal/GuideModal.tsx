"use client";

import { X, BookOpen, TrendingUp, Zap, BarChart3, Activity, Clock3, ShieldAlert, Radar, WalletCards, Database, SlidersHorizontal } from "lucide-react";

const sections = [
  {
    title: "Start here: run a scan",
    icon: SlidersHorizontal,
    body: "Choose a timeframe, then choose either a strategy or technical indicators. Press Scan Market and inspect the results.",
    bullets: [
      "Strategy mode: Trend Rider or Breakout Blitz applies that strategy's own rules.",
      "Indicator mode: choose indicators. A directional result needs agreement from at least two different indicator groups; several indicators from one group alone are not enough.",
      "Search filters the displayed stocks. Auto-refresh repeats scans at the selected interval while the page is open.",
      "Changing timeframe clears old results. Run a new scan after switching.",
    ],
  },
  {
    title: "Trend Rider: what each type means",
    icon: TrendingUp,
    body: "Trend Rider looks for an orderly upward or downward trend. It scores nine types of evidence: EMA alignment, ADX and directional pressure, Supertrend, MACD, trend efficiency, swing structure, RSI, 21 EMA slope and volume pressure.",
    bullets: [
      "Trend Start: a new direction is emerging. A recent trigger such as a Supertrend flip, 9/21 EMA cross, DI cross or range break is supported by rising ADX (at least 16) and persistent trend evidence. It is early, so it can be less established.",
      "Trend Pullback: an existing trend temporarily returns toward the 21 EMA area, then shows signs of resuming in the original direction.",
      "Trend Ride: a strong, orderly trend is already in progress and is not excessively stretched from its moving averages.",
      "Trend Score (0–100) rates alignment with the rules. It is not a win probability. Check the factor list to see what passed or failed.",
      "The engine filters noisy, short-lived moves using longer-term efficiency, 50 EMA slope, repeated EMA whipsaws, RSI and extension limits.",
    ],
  },
  {
    title: "Breakout Blitz: every status explained",
    icon: Zap,
    body: "Breakout Blitz looks for a price base near a meaningful high/low level, then tracks whether price prepares, breaks, holds or loses that level.",
    bullets: [
      "Pre-Breakout — COILING: price is still near/below resistance (or near/above support for a downside setup). The level has been tested at least twice, the base is tight with lows holding, price is on the relevant side of the 50 EMA, and volume is building OR momentum is turning. This is a watchlist setup; the level has not yet broken.",
      "Pre-Breakout — TRIGGERED: price has crossed the level with credible volume and a strong close, but the required hold test is not complete yet. A trigger/entry plan has been recorded; do not confuse this pending state with a fully confirmed breakout.",
      "Breakout Confirmed: the triggered move has held the level for the required candles and has peak volume of at least 1.4× with RSI/MACD aligned. Hold test: 1 candle on 1H, 2 on 15m, 3 on 5m. A decisive break (at least 2× volume, close in the top/bottom 25% of its candle, and not over-extended) can confirm on the break candle.",
      "Breakout Failed: a credible break closes back at least 0.3 ATR through the level, or the frozen stop is hit. A weak poke that never qualified as credible is treated as noise, not a failed breakout.",
      "Pre-breakout needs a level at least 3 candles old, at least 2 separate tests, a tight base, price on the correct side of the 50 EMA, volume-or-momentum evidence and a Setup Score of at least 55.",
      "Setup Score weights: proximity 25%, consolidation 20%, volume 20%, momentum 20%, structure 15%. It is a setup-quality score, not a probability.",
    ],
  },
  {
    title: "Breakout levels: trigger, retest, extension",
    icon: Radar,
    body: "The price shown as Entry is the strategy's trigger reference, not necessarily the latest traded price.",
    bullets: [
      "Trigger / planned entry: just beyond the breakout level. A retest zone shows the area where price may revisit the broken level.",
      "Stop: placed beyond the base/swing structure using ATR-based limits. Target is a measured move, bounded by the engine's risk-multiple limits.",
      "Extended: if price has moved more than 1.5 ATR beyond the trigger, the app warns that the move may have run too far from the planned entry. Do not treat the old trigger as the current price.",
      "Live Risk/Reward estimates the ratio from the latest close, which can differ from the original plan.",
      "Pre-breakout setups can invalidate at the frozen stop and expire after about 4 days. Confirmed setups leave the board at target or after about 3 days; failed setups after about 1 day. A failed level cannot immediately re-arm.",
    ],
  },
  {
    title: "BUY, SELL and WATCH",
    icon: BarChart3,
    body: "These are strategy labels at the time of the scan. They are not personal instructions to trade.",
    bullets: [
      "BUY: the selected scanner strategy has produced a bullish directional signal.",
      "SELL: the selected scanner strategy has produced a bearish directional signal. It does not mean every user should short or sell a holding.",
      "WATCH: the rules identify something to monitor, but there is no active directional entry signal. In Breakout Blitz, distinguish COILING, TRIGGERED and FAILED.",
      "A stronger bullish reading has closed-candle price structure, momentum and relevant volume supporting the same direction. A stronger bearish reading has those factors supporting downward movement.",
      "Mixed readings, low/weak volume, a failed breakout, a stretched price, stale/simulated data or a tiny historical sample are caution flags. No combination guarantees an outcome.",
    ],
  },
  {
    title: "Scores, entry, stop, target and risk/reward",
    icon: ShieldAlert,
    body: "Read the explanation and price levels together; never rely on one headline number.",
    bullets: [
      "Trend Score / Setup Score: how well the setup matches its strategy rules. Neither is a probability.",
      "Confidence: a heuristic quality score for the general scanner. It is not a percentage chance of profit.",
      "Entry: the signal's recorded trigger or close reference. Stop Loss: the planned invalidation level. Target: the planned objective.",
      "Risk/Reward compares planned reward distance with planned risk distance. A high ratio does not make a setup safe or likely to succeed.",
      "Signal entry, stop and target are frozen when the signal is created. New candles do not silently move those levels. The Trend Rider trailing stop is advisory and separate from the fixed plan.",
      "Both engines evaluate closed candles for signal classification. The currently forming candle cannot flip a signal; a displayed live price can still change.",
    ],
  },
  {
    title: "Timeframes and timing",
    icon: Clock3,
    body: "The timeframe changes the candle size and how quickly a setup can change.",
    bullets: [
      "1H Swing: hourly candles for broader moves. Default stop/target percentages are 1.5% / 2.5%.",
      "5M Scalp: five-minute candles for shorter intraday moves. Default stop/target percentages are 0.4% / 0.8%.",
      "These percentages are engine defaults, not recommended risk limits or expected returns. Shorter timeframes are generally noisier.",
      "Today, Next Session, 2–3 Sessions or Later are approximate timing labels where shown, not promises about when a move will happen.",
    ],
  },
  {
    title: "Indicators in plain language",
    icon: Activity,
    body: "Indicators describe different aspects of price. Use them together and understand that some are related to one another.",
    bullets: [
      "RSI: momentum strength; MACD: momentum direction/change; Momentum: speed and direction of price movement.",
      "EMA / SMA crossovers: compare faster and slower average prices. Supertrend: trend direction. ADX: trend strength, not direction.",
      "VWAP: volume-weighted average price. Bollinger Bands: volatility range. ATR: typical price movement/volatility.",
      "Volume Spike: unusually active trading. Price Action: candle behaviour. Support & Resistance: areas where price previously reacted.",
      "Breakout Detection: price moving beyond a boundary. Gap Up/Down: a jump between sessions. Trend Strength: directional persistence.",
    ],
  },
  {
    title: "Market regime, consensus and stock analysis",
    icon: BarChart3,
    body: "Open a stock's detailed analysis to see the context behind its scanner result.",
    bullets: [
      "Market regime: UPTREND, DOWNTREND or SIDEWAYS, based on price and moving-average relationships.",
      "Indicator Consensus: Strongly Bullish, Bullish, Mixed, Bearish or Strongly Bearish. Mixed means the indicators do not agree clearly.",
      "The analysis drawer combines chart context, indicator readings, strategy factors and the available trade plan.",
      "A strategy and indicator consensus can disagree because they measure different things. Read the factor details rather than hiding the disagreement.",
    ],
  },
  {
    title: "Chart Dashboard, radar and alerts",
    icon: Radar,
    body: "The Chart Dashboard is a Breakout Blitz-only workspace. It is fed by Breakout Blitz radar/alerts, not by the general Trend Rider scanner.",
    bullets: [
      "Radar groups stocks into Pre-Breakout, Breakout Confirmed and Breakout Failed. Select a row to open that stock's chart.",
      "Alerts Feed records status changes. Select an alert to open its stock; mark alerts read or clear the history.",
      "Background breakout scan checks every 30 seconds while this page is open. Desktop notifications need browser permission and the tab must stay open.",
      "Always re-check the latest status and price when opening a chart; a setup can change or expire.",
    ],
  },
  {
    title: "Historical Edge and backtesting",
    icon: BarChart3,
    body: "Historical Edge tests how prior signals behaved in the available candle history. Each issued signal is counted once, using a conservative fill reference.",
    bullets: [
      "Hit rate: share of tested occurrences that reached target before stop within the test horizon.",
      "Occurrences: number of historical examples. Average return: average result of those examples.",
      "Small samples are unstable. Historical outcomes do not predict the next signal and may not include every real-world cost or execution issue.",
      "The engine uses the same signal lifecycle rules in the historical replay; signal levels stay fixed after issue.",
    ],
  },
  {
    title: "All Instruments, data and market clock",
    icon: Database,
    body: "The overview ticker and All Instruments area help locate supported equities and indices.",
    bullets: [
      "Use Equities / Indices filters and search to find an instrument. The configured universe is not necessarily every security listed on NSE.",
      "Live means a configured provider returned market data. Sim means simulated fallback data was used. Never treat Sim prices as actual market prices.",
      "Data can be delayed or unavailable. Check the badge and quote freshness before interpreting any result.",
      "The IST clock shows India time; the theme toggle changes light/dark appearance.",
      "Index volume may be unavailable or not comparable with individual-stock traded volume, so volume-dependent checks can be neutral or unavailable.",
    ],
  },
  {
    title: "Paper Trading, exports and cloud sync",
    icon: WalletCards,
    body: "Paper Trading is for recording hypothetical trades and learning how a plan behaves. It does not send orders to a broker.",
    bullets: [
      "Use the paper order form to record a simulated position, then review open positions, holdings/funds and trade history.",
      "CSV / Excel export saves scan results for later review.",
      "Optional Supabase sync can store supported paper-trading data when the project is configured with the required credentials.",
      "The app does not provide broker order routing or automatic real-money execution.",
    ],
  },
  {
    title: "A sensible review checklist",
    icon: ShieldAlert,
    body: "There is no score or label that makes buying or selling automatically appropriate. Use this checklist to judge whether a result is clear enough to study further.",
    bullets: [
      "1. Confirm the data badge says Live and the quote is current; do not base a real-world decision on Sim data.",
      "2. Wait for the relevant candle to close. A Pre-Breakout COILING setup is only a watch item; TRIGGERED is still awaiting its hold test unless the decisive-break rule has confirmed it.",
      "3. Prefer clear agreement between direction, price structure, momentum and relevant volume. Investigate disagreements instead of ignoring them.",
      "4. Check the original entry/trigger, whether price is extended, the retest zone, the stop, target and risk/reward from the current price.",
      "5. For Trend Rider, identify whether it is Start, Pullback or Ride and whether the trend is stretched. For Breakout Blitz, confirm the exact status and level.",
      "6. Review Historical Edge occurrences, not just hit rate. Consider liquidity, gaps, transaction costs and slippage.",
      "7. Use paper trading to practise and record outcomes. Never rely on one scanner result or treat this checklist as a buy/sell instruction.",
    ],
  },
];

export default function GuideModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/65 p-3 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="nexora-guide-title">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-line/25 bg-panel shadow-2xl">
        <header className="flex items-center justify-between border-b border-line/20 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 place-items-center rounded-xl border border-buy/25 bg-buy/10 text-buy"><BookOpen size={17} /></span>
            <div>
              <h2 id="nexora-guide-title" className="text-base font-semibold text-ink">Alpha Nexora — Complete User Guide</h2>
              <p className="mt-0.5 text-xs text-dim">Plain-language explanations of the app, statuses, scores and workflows</p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-lg p-2 text-dim hover:bg-panel2 hover:text-ink" aria-label="Close guide"><X size={18} /></button>
        </header>
        <div className="overflow-y-auto p-4 sm:p-6">
          <div className="mb-5 rounded-xl border border-watch/25 bg-watch/5 p-3 text-xs leading-5 text-ink">
            <strong>Important:</strong> This guide explains what the software's labels mean. It does not tell you to buy or sell a particular stock. Signals, scores, timing estimates and historical results are not guarantees or personal financial advice.
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {sections.map((section, index) => {
              const Icon = section.icon ?? Activity;
              return (
                <section key={section.title} className="rounded-xl border border-line/20 bg-panel2/35 p-4">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="grid h-7 w-7 place-items-center rounded-lg bg-buy/10 text-buy"><Icon size={15} /></span>
                    <h3 className="text-sm font-semibold text-ink">{String(index + 1).padStart(2, "0")} · {section.title}</h3>
                  </div>
                  <p className="mb-3 text-xs leading-5 text-dim">{section.body}</p>
                  <ul className="space-y-1.5">
                    {section.bullets.map((bullet) => <li key={bullet} className="flex gap-2 text-xs leading-5 text-ink/90"><span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-buy" />{bullet}</li>)}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
        <footer className="flex items-center justify-between border-t border-line/20 px-5 py-3">
          <p className="text-[10px] text-dim">Understand the status. Verify the data. Review the risk.</p>
          <button onClick={onClose} className="rounded-lg bg-buy px-4 py-2 text-xs font-semibold text-[#07130e] hover:brightness-110">Got it</button>
        </footer>
      </div>
    </div>
  );
}
