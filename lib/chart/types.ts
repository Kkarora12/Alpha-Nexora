import type { Candle } from "@/types";
import type { ChartInterval } from "./intervals";

export type ChartPayload = {
  symbol: string;
  name: string;
  interval: ChartInterval;
  isIndex: boolean;
  candles: Candle[];
  ltp: number;
  changePct: number;
  dataSource: "live" | "mock";
  provider: string;
  asOf: string;
};
