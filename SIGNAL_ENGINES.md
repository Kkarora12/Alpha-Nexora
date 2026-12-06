# Breakout Blitz & Trend Rider — how the engines work now

## The one rule both engines follow
**A signal is born on one candle, its trade levels are frozen on that candle, and nothing about them changes afterwards.**
Entry, stop-loss and target are computed once (with the ATR of that candle) and carried unchanged until the signal
ends (target hit, stopped out, invalidated, trend over, or expired). A new signal gets a new `signalId` and new levels.

Both engines walk the candles forward once, using only `candles[0..k]` at step `k`, and memoise the result on the base
candle array (`seriesMemo`). The reading at candle `k` is therefore identical no matter how many candles come after it:
**no repainting**, and historical signals stay put when a new candle forms.

On a live feed only **closed** candles are judged (`closedCandles` in `lib/marketApi.ts`); the forming candle can't flip a
classification. The live price is still shown (`ltp`, live R:R, "extended" warnings) but never moves a level.

## Breakout Blitz (`lib/breakout/analyze.ts`)
| Status | Meaning |
|---|---|
| Pre-Breakout (`coiling`) | Tested level, real coil (tight, lows holding), price above its 50 EMA, plus volume build-up **or** momentum turning. Entry = buy-stop just through the level. |
| Pre-Breakout (`triggered`) | The level broke on credible volume with a strong close, hold test not yet complete. Plan already fixed. |
| Breakout Confirmed | Triggered break that **held** the level for N candles (1h:1, 15m:2, 5m:3), peak volume ≥ 1.4×, RSI/MACD aligned. A decisive break (≥ 2× volume, ≥ 75% close, not over-extended) confirms on the break candle. |
| Breakout Failed | A *credible* break that closed back 0.3 ATR under the level (or hit the frozen stop). Weak pokes are noise, not failures. |

* **Entry** is the trigger price just through the level, not the live price. `plan.entryZone` gives the retest zone;
  `plan.extended` / `plan.entryNote` warn when price has run > 1.5 ATR past the trigger (don't chase).
  `plan.liveRiskReward` is the reward:risk you would get entering at the latest close.
* **Stop** = under the base low (clamped to 1.0–2.5 ATR and always safely beyond the current price); **target** = measured
  move bounded to 2–4R. Both frozen.
* Stricter pre-breakout gates: level must be ≥ 3 candles old (a steady trend's moving extreme isn't a level), ≥ 2 separate tests,
  coil with non-sagging lows, price on the right side of the 50 EMA, volume-or-momentum evidence, score ≥ 55.
* Pre-breakout setups are invalidated when price loses the frozen stop and expire after ~4 days; confirmed signals leave
  the board when the target is hit or after ~3 days; failed signals after ~1 day. A failed level can't re-arm immediately.

## Trend Rider (`lib/trend/rider.ts`)
Scores trend quality 0–100 every candle from nine pieces of evidence (EMA stack, ADX + DI, Supertrend, MACD, **Kaufman
efficiency ratio** to separate real trends from noisy moves, swing structure, RSI regime, 21 EMA slope, volume pressure),
then looks for three opportunities:

* **Trend Start** — fresh trigger (Supertrend flip / 9-21 cross / DI cross / range breakout) in the last few candles with a
  rising ADX ≥ 16. Fires before ADX reaches the old 23 threshold.
* **Pullback** — established trend dipped into the 21 EMA zone and resumed.
* **Trend Ride** — strong, orderly trend that is not yet stretched.

Guards against "temporary price movements": efficiency over 3× the window, 50 EMA leaning with the trend, a cap on 21 EMA
whipsaws, the trend context must exist on previous candles (3 for starts), stretch limits from the 9/21 EMAs, RSI cap.
Plan: entry = signal candle close; stop = recent swing ∓ 0.25 ATR (1.2–3 ATR); target = 2R (2.5R for the strongest trends);
an advisory chandelier trailing stop is shown but is not part of the fixed plan. The coarse EMA50/200 regime gate no longer
vetoes Trend Rider (it lags at trend turns); the regime only adjusts confidence.

## Backtests
Lifecycle signals stay "live" for many candles, so the historical-edge backtest counts each signal **once, on the candle it
was issued**, filled at the trigger or the close, whichever is worse for the trader. 

## Tuning
All thresholds are named constants: `T` (breakout) and `TR` (trend). Run `npm test` after changing them.
