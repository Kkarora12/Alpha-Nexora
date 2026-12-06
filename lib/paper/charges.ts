import { Product, Side } from "./types";

// Approximate NSE equity charges (modelled on a typical discount broker's
// published schedule). Real rates change and vary by broker -- treat these as
// realistic estimates for practice, not a contract note.
const BROKERAGE_RATE = 0.0003; // 0.03% ...
const BROKERAGE_CAP = 20; // ... or ₹20, whichever is lower (intraday only; delivery is free)
const EXCHANGE_TXN_RATE = 0.0000297; // NSE transaction charge
const SEBI_RATE = 0.000001; // ₹10 per crore
const GST_RATE = 0.18; // on brokerage + exchange + SEBI

const round2 = (n: number) => Math.round(n * 100) / 100;

export type ChargeBreakdown = {
  brokerage: number;
  stt: number;
  exchange: number;
  sebi: number;
  stamp: number;
  gst: number;
  total: number;
};

export function computeCharges(product: Product, side: Side, turnover: number): ChargeBreakdown {
  const intraday = product === "MIS";
  const brokerage = intraday ? Math.min(BROKERAGE_CAP, turnover * BROKERAGE_RATE) : 0;
  const stt = intraday ? (side === "SELL" ? turnover * 0.00025 : 0) : turnover * 0.001;
  const exchange = turnover * EXCHANGE_TXN_RATE;
  const sebi = turnover * SEBI_RATE;
  const stamp = side === "BUY" ? turnover * (intraday ? 0.00003 : 0.00015) : 0;
  const gst = (brokerage + exchange + sebi) * GST_RATE;
  const total = brokerage + stt + exchange + sebi + stamp + gst;
  return {
    brokerage: round2(brokerage),
    stt: round2(stt),
    exchange: round2(exchange),
    sebi: round2(sebi),
    stamp: round2(stamp),
    gst: round2(gst),
    total: round2(total),
  };
}
