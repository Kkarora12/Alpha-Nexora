import Link from "next/link";
import Image from "next/image";
import ThemeToggle from "@/components/ThemeToggle";
import {
  Activity, ArrowRight, ArrowUpRight, BarChart3, Bell, BookOpen, Check, ChevronRight,
  CircleDot, Crosshair, Database, Gauge, LineChart, Radar,
  ScanSearch, ShieldCheck, SlidersHorizontal, TrendingUp,
  WalletCards, Zap,
} from "lucide-react";

const strategies = [
  {
    name: "Trend Rider",
    tag: "Trend following",
    icon: TrendingUp,
    tone: "text-buy",
    description: "Looks for established directional strength using ADX, 9/21 EMA alignment and Supertrend confirmation.",
    checks: ["Trend strength confirmation", "EMA alignment", "Supertrend direction"],
  },
  {
    name: "Breakout Blitz",
    tag: "Momentum breakout",
    icon: Zap,
    tone: "text-watch",
    description: "Tracks a tested price level through a tight base, a potential trigger, confirmation or failure. It checks volume, momentum and price structure.",
    checks: ["Repeated level tests and consolidation", "Volume or momentum evidence", "Breakout hold or failure checks"],
  },
];

const steps = [
  ["01", "Connect to market data", "The quote API resolves market prices and candle history through the configured provider chain."],
  ["02", "Choose your scan setup", "Select 1H Swing or 5M Scalp, then choose the indicators and strategy modules you want to evaluate."],
  ["03", "Analyze the universe", "Alpha Nexora calculates technical indicators and evaluates each stock against the selected rules."],
  ["04", "Review and investigate", "Explore the signal table, open an individual chart, inspect the stock analysis and review its historical edge."],
];

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      <span className="brand-mark grid h-9 w-9 place-items-center rounded-xl border border-buy/25 bg-buy/10 font-mono text-[11px] font-extrabold tracking-[-0.08em] text-buy">
        NX
      </span>
      <span className="font-display text-[16px] font-semibold tracking-tight text-white">Alpha <span className="text-buy">Nexora</span></span>
    </Link>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-buy/20 bg-buy/[0.06] px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-buy">{children}</div>;
}

export default function HomePage() {
  return (
    <main className="signature-shell marketing-page min-h-screen overflow-hidden bg-[#090b10] text-[#eef1f6]">
      <div className="pointer-events-none fixed inset-0 -z-0 opacity-50" aria-hidden="true">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_0%,rgba(40,190,135,0.12),transparent_42%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.025)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.025)_1px,transparent_1px)] bg-[size:64px_64px] [mask-image:linear-gradient(to_bottom,black,transparent_72%)]" />
      </div>

      <header className="relative z-10 border-b border-white/[0.07]">
        <nav className="mx-auto flex h-[72px] max-w-7xl items-center justify-between px-5 sm:px-8">
          <Brand />
          <div className="hidden items-center gap-8 md:flex">
            <a href="#platform" className="text-[13px] text-slate-400 transition hover:text-white">Platform</a>
            <a href="#strategies" className="text-[13px] text-slate-400 transition hover:text-white">Strategies</a>
            <a href="#how-it-works" className="text-[13px] text-slate-400 transition hover:text-white">How it works</a>
            <a href="#user-guide" className="text-[13px] text-slate-400 transition hover:text-white">User guide</a>
            <a href="#methodology" className="text-[13px] text-slate-400 transition hover:text-white">Methodology</a>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <Link href="/terminal" className="inline-flex items-center gap-2 rounded-lg border border-buy/30 bg-buy px-4 py-2.5 text-[12px] font-semibold text-[#06120d] shadow-[0_8px_30px_rgba(48,205,143,0.12)] transition hover:-translate-y-0.5 hover:brightness-110">
              Open terminal <ArrowUpRight size={14} />
            </Link>
          </div>
        </nav>
      </header>

      <section className="relative z-10 mx-auto grid max-w-7xl items-center gap-14 px-5 pb-24 pt-20 sm:px-8 lg:grid-cols-[1.02fr_0.98fr] lg:gap-10 lg:pb-32 lg:pt-28">
        <div>
          <Eyebrow><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-buy" /> NSE EQUITY MARKET INTELLIGENCE</Eyebrow>
          <h1 className="max-w-3xl font-display text-[clamp(42px,6vw,76px)] font-semibold leading-[1.04] tracking-[-0.055em] text-white">
            Find the signal.<br />
            <span className="bg-gradient-to-r from-buy via-[#83dcb7] to-[#a8b4ff] bg-clip-text text-transparent">Understand the setup.</span>
          </h1>
          <p className="mt-7 max-w-xl text-[15px] leading-7 text-slate-400 sm:text-[17px]">
            Alpha Nexora is an equity market scanner that brings live market data, technical indicators, strategy-based signals and stock-level analysis into one focused workspace.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link href="/terminal" className="inline-flex items-center justify-center gap-2 rounded-xl bg-buy px-6 py-3.5 text-[13px] font-semibold text-[#06120d] transition hover:-translate-y-0.5 hover:brightness-110">
              Launch Alpha Nexora <ArrowRight size={16} />
            </Link>
            <a href="#how-it-works" className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-6 py-3.5 text-[13px] font-medium text-slate-200 transition hover:border-white/20 hover:bg-white/[0.06]">
              Explore how it works <ChevronRight size={15} />
            </a>
          </div>
          <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-white/[0.08] pt-6 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-2"><Check size={13} className="text-buy" /> Equity-focused scanner</span>
            <span className="inline-flex items-center gap-2"><Check size={13} className="text-buy" /> 1H Swing and 5M Scalp</span>
            <span className="inline-flex items-center gap-2"><Check size={13} className="text-buy" /> Paper trading workspace</span>
          </div>
        </div>

        <div className="relative mx-auto w-full max-w-[620px]">
          <div className="absolute -inset-8 rounded-[32px] bg-buy/[0.07] blur-3xl" />
          <div className="relative overflow-hidden rounded-2xl border border-white/[0.12] bg-[#10141c] shadow-[0_35px_100px_rgba(0,0,0,0.5)]">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
              <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-buy" /><span className="font-mono text-[10px] uppercase tracking-[0.14em] text-slate-400">Market overview</span></div>
              <span className="rounded-md border border-buy/20 bg-buy/10 px-2 py-1 font-mono text-[9px] text-buy">LIVE / SIM LABELLED</span>
            </div>
            <div className="grid grid-cols-3 gap-2 p-3 sm:p-4">
              {[
                ["NIFTY 50", "23,842.10", "+0.64%"],
                ["BANK NIFTY", "51,204.35", "+0.42%"],
                ["SENSEX", "78,553.20", "-0.18%"],
              ].map(([label, value, change]) => (
                <div key={label} className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
                  <div className="font-mono text-[8px] tracking-wider text-slate-500">{label}</div>
                  <div className="mt-2 font-mono text-[13px] font-medium text-slate-100 sm:text-[15px]">{value}</div>
                  <div className={`mt-1 font-mono text-[10px] ${change.startsWith("+") ? "text-buy" : "text-sell"}`}>{change}</div>
                </div>
              ))}
            </div>
            <div className="px-4 pb-3">
              <div className="flex items-center justify-between"><div><div className="text-[11px] font-medium text-white">Signal intelligence</div><div className="mt-1 text-[9px] text-slate-500">Illustrative interface preview · not live market data</div></div><span className="rounded-md border border-white/10 px-2 py-1 font-mono text-[9px] text-slate-400">1H SWING</span></div>
              <div className="mt-3 overflow-hidden rounded-xl border border-white/[0.07]">
                <div className="grid grid-cols-[1.1fr_0.8fr_0.8fr] gap-2 bg-white/[0.035] px-3 py-2 font-mono text-[8px] uppercase tracking-wider text-slate-500"><span>Symbol</span><span>Strategy</span><span>Signal</span></div>
                {[
                  ["RELIANCE", "Trend Rider", "BUY", "text-buy"],
                  ["HDFCBANK", "Breakout Blitz", "WATCH", "text-amber-300"],
                  
                ].map(([symbol, strategy, signal, tone]) => (
                  <div key={symbol} className="grid grid-cols-[1.1fr_0.8fr_0.8fr] items-center gap-2 border-t border-white/[0.06] px-3 py-3">
                    <span className="font-mono text-[10px] font-semibold text-slate-200">{symbol}</span><span className="truncate text-[9px] text-slate-400">{strategy}</span><span className={`font-mono text-[9px] font-semibold ${tone}`}>{signal}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2 border-t border-white/[0.07] bg-black/20 p-3">
              {[["200+", "NSE equities"], ["19", "Indices"], ["2", "Strategy modules"]].map(([v, l]) => <div key={l} className="text-center"><div className="font-display text-[17px] font-semibold text-white">{v}</div><div className="mt-0.5 text-[9px] text-slate-500">{l}</div></div>)}
            </div>
          </div>
        </div>
      </section>

      <section id="platform" className="relative z-10 border-y border-white/[0.07] bg-white/[0.018]">
        <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8">
          <div className="max-w-2xl">
            <Eyebrow><ScanSearch size={12} /> THE PLATFORM</Eyebrow>
            <h2 className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">A complete workflow, from market scan to stock-level context.</h2>
            <p className="mt-4 text-[14px] leading-7 text-slate-400">Alpha Nexora is built to help you narrow a broad equity universe into a manageable list of setups, then inspect the context behind each result.</p>
          </div>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {([
              { icon: Radar, title: "Market scanner", description: "Scan the supported NSE equity universe with selected indicators and strategy modules. Filter results and inspect the signal behind each stock." },
              { icon: LineChart, title: "Chart workspace", description: "Open an individual stock chart, change intervals and chart types, inspect indicators, and view entry, stop and target reference levels." },
              { icon: BarChart3, title: "Technical indicators", description: "Evaluate RSI, MACD, moving averages, Supertrend, VWAP, Bollinger Bands, ATR, ADX, volume and price-action context." },
              { icon: WalletCards, title: "Paper trading", description: "Explore simulated orders, positions, holdings, funds and trade history without routing orders to a broker." },
              { icon: Bell, title: "Breakout radar and alerts", description: "Group detected setups into pre-breakout, confirmed breakout and failed breakout categories, with an alert feed." },
              { icon: Database, title: "Market data providers", description: "Use the provider chain for quote and candle data. The interface labels each stock as Live or Sim so the data source is visible." },
            ]).map(({ icon: FeatureIcon, title, description }) => (
              <article key={title} className="rounded-2xl border border-white/[0.08] bg-[#10141b] p-6 transition hover:-translate-y-1 hover:border-buy/25">
                <span className="grid h-10 w-10 place-items-center rounded-xl border border-buy/20 bg-buy/[0.07] text-buy"><FeatureIcon size={19} /></span>
                <h3 className="mt-5 font-display text-[16px] font-semibold text-white">{title}</h3>
                <p className="mt-2 text-[12px] leading-6 text-slate-400">{description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="strategies" className="relative z-10 mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:py-24">
        <div className="max-w-2xl">
          <Eyebrow><Crosshair size={12} /> STRATEGY MODULES</Eyebrow>
          <h2 className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">Three different ways to read market structure.</h2>
          <p className="mt-4 text-[14px] leading-7 text-slate-400">The strategy modules are rule-based composites of technical indicators. They are not an autonomous AI that predicts prices or guarantees outcomes.</p>
        </div>
        <div className="mt-10 grid gap-4 lg:grid-cols-3">
          {strategies.map((strategy) => {
            const StrategyIcon = strategy.icon;
            return <article key={strategy.name} className="rounded-2xl border border-white/[0.08] bg-[#10141b] p-6">
              <div className="flex items-center justify-between"><span className={`grid h-11 w-11 place-items-center rounded-xl border border-white/10 bg-white/[0.03] ${strategy.tone}`}><StrategyIcon size={20} /></span><span className="rounded-full border border-white/10 px-2.5 py-1 font-mono text-[9px] text-slate-500">{strategy.tag}</span></div>
              <h3 className="mt-6 font-display text-xl font-semibold text-white">{strategy.name}</h3>
              <p className="mt-3 min-h-[72px] text-[12px] leading-6 text-slate-400">{strategy.description}</p>
              <ul className="mt-5 space-y-2 border-t border-white/[0.07] pt-5">
                {strategy.checks.map((check) => <li key={check} className="flex items-center gap-2 text-[11px] text-slate-300"><Check size={13} className={strategy.tone} />{check}</li>)}
              </ul>
            </article>;
          })}
        </div>
      </section>

      <section id="how-it-works" className="relative z-10 border-y border-white/[0.07] bg-white/[0.018]">
        <div className="mx-auto grid max-w-7xl gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[0.8fr_1.2fr] lg:py-24">
          <div>
            <Eyebrow><SlidersHorizontal size={12} /> HOW IT WORKS</Eyebrow>
            <h2 className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">From a broad universe to a focused watchlist.</h2>
            <p className="mt-4 text-[13px] leading-7 text-slate-400">A single scan action runs the selected pipeline. You can then move from the result table into charts, detailed analysis and paper-trading tools.</p>
            <Link href="/terminal" className="mt-7 inline-flex items-center gap-2 text-[12px] font-semibold text-buy hover:text-white">Explore the terminal <ArrowRight size={14} /></Link>
          </div>
          <div className="space-y-3">
            {steps.map(([number, title, description]) => <div key={number} className="flex gap-5 rounded-xl border border-white/[0.07] bg-[#10141b] p-5">
              <span className="font-mono text-[12px] text-buy">{number}</span>
              <div><h3 className="text-[13px] font-semibold text-white">{title}</h3><p className="mt-1.5 text-[11px] leading-6 text-slate-400">{description}</p></div>
            </div>)}
          </div>
        </div>
      </section>


      <section id="user-guide" className="relative z-10 border-y border-white/[0.07] bg-white/[0.018]">
        <div className="mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:py-24">
          <div className="max-w-3xl">
            <Eyebrow><BookOpen size={12} /> ALPHA NEXORA USER GUIDE</Eyebrow>
            <h2 className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">Know what every signal actually means.</h2>
            <p className="mt-4 text-[13px] leading-7 text-slate-400">
              Use this quick guide before interpreting a result. It explains the difference between an early setup, a triggered move, a confirmed breakout and a failed breakout — plus how to read trend signals, scores and trade-plan levels.
            </p>
          </div>

          <div className="mt-10 grid gap-4 lg:grid-cols-2">
            <article className="rounded-2xl border border-white/[0.08] bg-[#10141b] p-6">
              <div className="flex items-center gap-2 text-buy"><TrendingUp size={18}/><h3 className="font-display text-lg font-semibold text-white">Trend Rider: three signal types</h3></div>
              <div className="mt-5 space-y-4">
                <div><h4 className="text-[12px] font-semibold text-white">Trend Start</h4><p className="mt-1 text-[11px] leading-6 text-slate-400">A new direction may be forming. The engine looks for a recent directional trigger, rising ADX and evidence that the move is persisting. It is early, so it may be less established.</p></div>
                <div><h4 className="text-[12px] font-semibold text-white">Trend Pullback</h4><p className="mt-1 text-[11px] leading-6 text-slate-400">An existing trend temporarily pulls back toward the 21 EMA and then shows signs of resuming its original direction.</p></div>
                <div><h4 className="text-[12px] font-semibold text-white">Trend Ride</h4><p className="mt-1 text-[11px] leading-6 text-slate-400">A strong, orderly trend is already in progress and price is not too stretched from its moving averages.</p></div>
              </div>
              <p className="mt-5 border-t border-white/[0.07] pt-4 text-[10px] leading-5 text-slate-500">Trend Score (0–100) combines EMA alignment, ADX/DI, Supertrend, MACD, efficiency, swing structure, RSI, 21 EMA slope and volume pressure. It is a rule-quality score, not a win probability.</p>
            </article>

            <article className="rounded-2xl border border-white/[0.08] bg-[#10141b] p-6">
              <div className="flex items-center gap-2 text-amber-300"><Zap size={18}/><h3 className="font-display text-lg font-semibold text-white">Breakout Blitz: understand each stage</h3></div>
              <div className="mt-5 space-y-3">
                <div className="rounded-lg border border-amber-300/20 bg-amber-300/[0.04] p-3"><h4 className="text-[12px] font-semibold text-amber-200">1. Pre-Breakout · Coiling</h4><p className="mt-1 text-[11px] leading-6 text-slate-400">Price is near a tested level, moving in a tight base with lows holding. The level has at least two separate tests, price is on the correct side of the 50 EMA, and volume is building OR momentum is turning. The level has not broken yet. This is a watch setup, not a confirmed breakout.</p></div>
                <div className="rounded-lg border border-sky-300/20 bg-sky-300/[0.04] p-3"><h4 className="text-[12px] font-semibold text-sky-200">2. Pre-Breakout · Triggered</h4><p className="mt-1 text-[11px] leading-6 text-slate-400">Price has crossed the level with credible volume and a strong close, but the hold test is still pending. The plan is recorded; confirmation is not complete yet.</p></div>
                <div className="rounded-lg border border-buy/20 bg-buy/[0.04] p-3"><h4 className="text-[12px] font-semibold text-buy">3. Breakout Confirmed</h4><p className="mt-1 text-[11px] leading-6 text-slate-400">Price held the broken level for the required candles, with peak volume at least 1.4× and RSI/MACD aligned. A decisive move with at least 2× volume, a strong candle close and no excessive extension can confirm immediately.</p></div>
                <div className="rounded-lg border border-rose-300/20 bg-rose-300/[0.04] p-3"><h4 className="text-[12px] font-semibold text-rose-200">4. Breakout Failed</h4><p className="mt-1 text-[11px] leading-6 text-slate-400">A credible breakout closed back through the level by at least 0.3 ATR, or its planned stop was hit. This is a warning that the original setup failed, not a fresh entry signal.</p></div>
              </div>
              <p className="mt-5 border-t border-white/[0.07] pt-4 text-[10px] leading-5 text-slate-500">Pre-breakout requires a level at least 3 candles old and Setup Score of at least 55. Score weights: proximity 25%, consolidation 20%, volume 20%, momentum 20%, structure 15%.</p>
            </article>

            <article className="rounded-2xl border border-white/[0.08] bg-[#10141b] p-6">
              <div className="flex items-center gap-2 text-buy"><BarChart3 size={18}/><h3 className="font-display text-lg font-semibold text-white">Read the price plan correctly</h3></div>
              <ul className="mt-4 space-y-2 text-[11px] leading-6 text-slate-400">
                <li><strong className="text-slate-200">Entry / trigger:</strong> the price level used when the signal was created. For Breakout Blitz it is just beyond the breakout level, not necessarily the latest price.</li>
                <li><strong className="text-slate-200">Retest zone:</strong> an area where price may revisit the broken level.</li>
                <li><strong className="text-slate-200">Stop:</strong> the planned level where the setup is considered invalid.</li>
                <li><strong className="text-slate-200">Target:</strong> the planned objective based on the setup's measured move or risk multiple.</li>
                <li><strong className="text-slate-200">Extended:</strong> price has moved more than 1.5 ATR past the breakout trigger. The original entry may no longer be a sensible reference for the current price.</li>
                <li><strong className="text-slate-200">Risk/Reward:</strong> compares planned reward distance with planned risk distance. A larger ratio does not guarantee success.</li>
              </ul>
              <p className="mt-4 border-t border-white/[0.07] pt-4 text-[10px] leading-5 text-slate-500">Signal entry, stop and target are frozen when created. The Trend Rider trailing stop is advisory and separate from its fixed plan. Signals are evaluated on closed candles.</p>
            </article>

            <article className="rounded-2xl border border-white/[0.08] bg-[#10141b] p-6">
              <div className="flex items-center gap-2 text-sky-300"><ShieldCheck size={18}/><h3 className="font-display text-lg font-semibold text-white">When is a result stronger — and when to be cautious?</h3></div>
              <p className="mt-3 text-[11px] leading-6 text-slate-400">A result is more internally aligned when the direction, price structure, momentum and relevant volume evidence support the same direction, the candle has closed and the data is Live and current.</p>
              <ul className="mt-3 space-y-2 text-[11px] leading-6 text-slate-400">
                <li><strong className="text-buy">Bullish alignment:</strong> upward structure and momentum support the bullish signal; for a breakout, the level is held and status is Confirmed.</li>
                <li><strong className="text-rose-300">Bearish alignment:</strong> downward structure and momentum support the bearish signal; review the relevant downside level and its confirmation.</li>
                <li><strong className="text-amber-200">Caution:</strong> Pre-Breakout Coiling is not a breakout; Triggered may still be awaiting its hold test; Failed is a warning; mixed indicators, weak volume, an extended price, stale/Sim data or a tiny backtest sample weaken the evidence.</li>
              </ul>
              <p className="mt-4 border-t border-white/[0.07] pt-4 text-[10px] leading-5 text-slate-500">No score or status tells a user to buy or sell automatically. Check liquidity, gaps, costs and slippage, and practise with Paper Trading.</p>
            </article>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/[0.08] bg-[#10141b] p-4"><h3 className="text-[12px] font-semibold text-white">Timeframes</h3><p className="mt-2 text-[11px] leading-6 text-slate-400"><strong className="text-slate-200">1H Swing:</strong> hourly candles for broader moves. <strong className="text-slate-200">5M Scalp:</strong> five-minute candles for shorter, noisier moves. Timing labels such as Today or 2–3 Sessions are estimates only.</p></div>
            <div className="rounded-xl border border-white/[0.08] bg-[#10141b] p-4"><h3 className="text-[12px] font-semibold text-white">Scores & Historical Edge</h3><p className="mt-2 text-[11px] leading-6 text-slate-400">Confidence and setup scores are heuristic scores, not probabilities. Historical Edge shows prior tested occurrences, hit rate and average return. Always inspect sample size; past results do not predict future outcomes.</p></div>
            <div className="rounded-xl border border-white/[0.08] bg-[#10141b] p-4"><h3 className="text-[12px] font-semibold text-white">Data & other tools</h3><p className="mt-2 text-[11px] leading-6 text-slate-400">Live means provider data; Sim means simulated fallback. The Chart Dashboard is Breakout Blitz-only. Alerts monitor status changes. Paper Trading is simulated; exports save scan results.</p></div>
          </div>

          <div className="mt-8 flex flex-col gap-3 rounded-2xl border border-buy/20 bg-buy/[0.045] p-5 sm:flex-row sm:items-center sm:justify-between">
            <div><h3 className="text-[14px] font-semibold text-white">Need the full guide?</h3><p className="mt-1 text-[11px] leading-5 text-slate-400">Open the terminal guide for the complete indicator glossary, scanner workflow, market data notes, backtesting details and paper-trading explanation.</p></div>
            <Link href="/terminal" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-buy px-4 py-2.5 text-[11px] font-semibold text-[#06120d]">Open terminal guide <ArrowRight size={14}/></Link>
          </div>
        </div>
      </section>

      <section id="methodology" className="relative z-10 mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:py-24">
        <div className="grid gap-10 lg:grid-cols-2">
          <div>
            <Eyebrow><ShieldCheck size={12} /> TRANSPARENCY & METHODOLOGY</Eyebrow>
            <h2 className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">Useful context. No promises of prediction.</h2>
            <p className="mt-4 text-[13px] leading-7 text-slate-400">Alpha Nexora is a research and analysis tool. Its signals are rule-based outputs from historical and current market data; they are not investment recommendations and cannot guarantee future performance.</p>
          </div>
          <div className="space-y-3">
            <div className="rounded-xl border border-white/[0.08] bg-[#10141b] p-5">
              <div className="flex items-center gap-2 text-[12px] font-semibold text-white"><Gauge size={16} className="text-buy" /> Historical Edge</div>
              <p className="mt-2 text-[11px] leading-6 text-slate-400">Where available, each signal includes a stock-specific historical backtest. It reports prior occurrences, hit rate and average return over a defined horizon. It is a historical base rate, not a forecast. Small samples and simulated data can distort results.</p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#10141b] p-5">
              <div className="flex items-center gap-2 text-[12px] font-semibold text-white"><Database size={16} className="text-buy" /> Live and simulated data</div>
              <p className="mt-2 text-[11px] leading-6 text-slate-400">Market data is resolved through the configured provider chain. If live data is unavailable, the application may use simulated data. Check each Live / Sim label before interpreting a quote or signal.</p>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#10141b] p-5">
              <div className="flex items-center gap-2 text-[12px] font-semibold text-white"><WalletCards size={16} className="text-buy" /> Paper trading only</div>
              <p className="mt-2 text-[11px] leading-6 text-slate-400">Paper trading is simulated. The project does not implement broker order routing, real-money execution, a full subscription system or a general-purpose user account backend.</p>
            </div>
          </div>
        </div>
        <div className="mt-10 rounded-xl border border-amber-300/15 bg-amber-300/[0.04] p-5 text-[11px] leading-6 text-slate-400">
          <strong className="text-amber-200">Important:</strong> Alpha Nexora is a software tool for market research and paper-trading practice. It does not provide financial advice. Verify data freshness and independently assess risk before making any financial decision.
        </div>
      </section>

      <section className="relative z-10 px-5 pb-20 sm:px-8">
        <div className="mx-auto max-w-7xl overflow-hidden rounded-3xl border border-buy/20 bg-[radial-gradient(ellipse_at_80%_20%,rgba(48,205,143,0.16),transparent_45%),#10161b] px-7 py-12 sm:px-12 sm:py-16">
          <div className="max-w-2xl">
            <Eyebrow><CircleDot size={12} /> YOUR WORKSPACE STARTS HERE</Eyebrow>
            <h2 className="font-display text-3xl font-semibold tracking-tight text-white sm:text-5xl">Bring your market workflow into focus.</h2>
            <p className="mt-4 text-[13px] leading-7 text-slate-400">Open the scanner, choose your setup and explore the signals with the context behind them.</p>
            <Link href="/terminal" className="mt-7 inline-flex items-center gap-2 rounded-xl bg-buy px-6 py-3.5 text-[12px] font-semibold text-[#06120d] transition hover:-translate-y-0.5 hover:brightness-110">Open Alpha Nexora terminal <ArrowRight size={15} /></Link>
          </div>
        </div>
      </section>

      <section id="about" className="relative z-10 border-y border-white/[0.07] bg-white/[0.018]">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-2 lg:items-center lg:py-24">
          <div>
            <Eyebrow><Activity size={12} /> ABOUT ALPHA NEXORA</Eyebrow>
            <h2 className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">Clarity for a more thoughtful market workflow.</h2>
            <p className="mt-5 text-[13px] leading-7 text-slate-400">
              Alpha Nexora brings market data, technical indicators, rule-based strategy signals, stock-level charts and paper-trading tools together in one focused workspace. The goal is to make it easier to explore market setups, understand the context behind a signal and review ideas without losing sight of risk.
            </p>
          </div>
          <div className="rounded-2xl border border-white/[0.08] bg-[#10141b] p-7 sm:p-8">
            <Eyebrow><CircleDot size={12} /> OUR JOURNEY</Eyebrow>
            <h3 className="font-display text-2xl font-semibold text-white">Built around a simple idea.</h3>
            <p className="mt-4 text-[12px] leading-7 text-slate-400">
              Alpha Nexora is being shaped around one practical question: how can market research feel more organised, transparent and accessible? We bring the scanning process, technical context and review tools into one place, then keep refining the experience around clarity and usability.
            </p>
            <p className="mt-3 text-[12px] leading-7 text-slate-400">
              The journey is ongoing. We believe useful tools should explain what they show, make their data sources visible and never present an estimate as a certainty.
            </p>
          </div>
        </div>
      </section>

      <section id="founder" className="relative z-10 mx-auto max-w-7xl px-5 py-20 sm:px-8 lg:py-24">
        <div className="overflow-hidden rounded-3xl border border-buy/20 bg-[radial-gradient(ellipse_at_75%_10%,rgba(48,205,143,0.12),transparent_42%),#10141b]">
          <div className="grid lg:grid-cols-[0.9fr_1.1fr]">
            <div className="relative min-h-[420px] bg-[#171b24] sm:min-h-[560px]">
              <Image
                src="/khushal-arora.png"
                alt="Khushal Arora"
                fill
                priority
                sizes="(max-width: 1024px) 100vw, 45vw"
                className="object-cover object-[center_28%]"
              />
            </div>
            <div className="flex flex-col justify-center px-7 py-10 sm:px-12 sm:py-14 lg:px-16">
              <Eyebrow><Activity size={12} /> FOUNDER</Eyebrow>
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-buy">Leadership</p>
              <h2 className="mt-3 font-display text-4xl font-semibold tracking-tight text-white sm:text-5xl">Khushal Arora</h2>
              <p className="mt-3 text-[14px] font-medium text-slate-300">Co-founder &amp; CEO, Alpha Nexora</p>
              <p className="mt-6 max-w-xl text-[13px] leading-7 text-slate-400">
                Focused on building a clear, practical market-analysis workspace, Khushal is helping shape Alpha Nexora around thoughtful research, transparent tools and a user experience that keeps the reasoning behind market signals in view.
              </p>
              <p className="mt-9 text-[15px] font-medium text-slate-200">Built with love ❤️</p>
            </div>
          </div>
        </div>
      </section>

      <section id="faq" className="relative z-10 border-y border-white/[0.07] bg-white/[0.018]">
        <div className="mx-auto max-w-4xl px-5 py-20 sm:px-8 lg:py-24">
          <div className="max-w-2xl">
            <Eyebrow><CircleDot size={12} /> FAQ</Eyebrow>
            <h2 className="font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">Frequently asked questions.</h2>
            <p className="mt-4 text-[13px] leading-7 text-slate-400">A few useful details about Alpha Nexora and the tools it provides.</p>
          </div>
          <div className="mt-9 space-y-3">
            {[
              ["What is Alpha Nexora?", "Alpha Nexora is an equity market scanner and analysis workspace with technical indicators, rule-based strategy signals, charts and paper-trading tools."],
              ["Which market does it cover?", "The platform is designed around the supported NSE equity and index universe included in the project."],
              ["What are Trend Rider and Breakout Blitz?", "They are rule-based strategy modules that evaluate different market conditions. Their outputs are analytical signals, not guaranteed predictions."],
              ["Does Alpha Nexora place real trades?", "No. The included paper-trading workspace is simulated and does not route real-money orders to a broker."],
              ["Is the market data always live?", "Not necessarily. The configured provider chain may fall back to simulated data when live data is unavailable. Check the Live / Sim labels in the terminal."],
              ["Are the signals financial advice?", "No. Signals are research outputs for analysis and practice. Historical results and estimated timing do not guarantee future outcomes."],
            ].map(([question, answer]) => (
              <details key={question} className="group rounded-xl border border-white/[0.08] bg-[#10141b] px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[13px] font-semibold text-white">
                  {question}
                  <ChevronRight size={15} className="shrink-0 text-buy transition group-open:rotate-90" />
                </summary>
                <p className="mt-3 pr-6 text-[12px] leading-6 text-slate-400">{answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <footer className="relative z-10 border-t border-white/[0.07]">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-7 text-[10px] text-slate-500 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <Brand />
          <span>Market research and paper-trading software. Not financial advice.</span>
          <Link href="/terminal" className="inline-flex items-center gap-1 text-slate-300 hover:text-buy">Launch terminal <ArrowUpRight size={12} /></Link>
        </div>
      </footer>
    </main>
  );
}
