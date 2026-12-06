import MarketScannerApp from "@/components/terminal/MarketScannerApp";

export const metadata = {
  title: "Trading Terminal | Alpha Nexora Market Scanner",
  description: "Scan NSE equities with technical indicators, strategy signals and market analytics.",
};

export default function TerminalPage() {
  return <MarketScannerApp />;
}
