// ---------------------------------------------------------------------------
// Paper-trading domain types. Everything here is SIMULATED: virtual money,
// simulated fills against the scanner's price feed. Nothing is ever sent to a
// real broker or exchange.
// ---------------------------------------------------------------------------

export type Side = "BUY" | "SELL";
export type OrderType = "MARKET" | "LIMIT" | "SL" | "SL_M";
export type Product = "MIS" | "CNC"; // MIS = intraday (margin), CNC = delivery
export type Validity = "DAY" | "IOC";
export type OrderStatus = "OPEN" | "TRIGGER_PENDING" | "COMPLETE" | "CANCELLED" | "REJECTED";

export type OrderInput = {
  symbol: string;
  name: string;
  side: Side;
  type: OrderType;
  product: Product;
  qty: number;
  price?: number; // LIMIT / SL
  trigger?: number; // SL / SL_M
  validity?: Validity;
  /** Auto-exit legs placed (as an OCO pair) once this order fills. */
  bracket?: { stopLoss: number; target: number };
  tag?: string; // e.g. the scan strategy that suggested the trade
};

export type Order = Omit<OrderInput, "validity"> & {
  id: string;
  validity: Validity;
  status: OrderStatus;
  filledPrice?: number;
  message?: string;
  placedAt: number;
  updatedAt: number;
  triggered?: boolean; // SL orders: trigger price has been hit
  parentId?: string;
  ocoGroup?: string;
  isExit?: boolean;
};

export type Trade = {
  id: string;
  orderId: string;
  symbol: string;
  name: string;
  side: Side;
  qty: number;
  price: number;
  product: Product;
  charges: number;
  time: number;
};

export type Position = {
  symbol: string;
  name: string;
  product: Product;
  qty: number; // signed: >0 long, <0 short, 0 closed
  avgPrice: number;
  realized: number; // gross realised P&L from closed quantity
  charges: number;
};

export type PaperSettings = {
  /** When true, orders are only accepted/filled during NSE hours and MIS auto-squares-off at 15:20 IST. */
  enforceMarketHours: boolean;
};

export type PaperState = {
  version: 1;
  startingCapital: number;
  cash: number;
  orders: Order[];
  trades: Trade[];
  positions: Position[];
  settings: PaperSettings;
  counter: number; // order ids (PT-n)
  tradeSeq: number; // trade ids (TR-n)
};

export type PaperSummary = {
  startingCapital: number;
  cash: number;
  positionMargin: number;
  blockedByOrders: number;
  available: number;
  unrealized: number;
  realizedNet: number;
  charges: number;
  equity: number;
  totalPnl: number;
};
