import type { Metadata, Viewport } from "next";
import { Space_Grotesk, Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const display = Space_Grotesk({ subsets: ["latin"], variable: "--font-display", weight: ["500", "600", "700"] });
const body = Inter({ subsets: ["latin"], variable: "--font-body" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "Alpha Nexora — NSE Equity Market Scanner & Trading Workspace",
  description:
    "Explore NSE equities with market data, technical indicators, strategy-based signals, stock charts, historical backtesting context and paper trading.",
  keywords: [
    "market scanner",
    "stock scanner",
    "AI trading",
    "technical indicators",
    "NSE",
    "algo trading signals",
  ],
  openGraph: {
    title: "Alpha Nexora — NSE Equity Market Scanner",
    description: "Explore NSE equities with technical indicators, strategy-based signals, charts and paper trading.",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  colorScheme: "dark light",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable}`}>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              try {
                var saved = localStorage.getItem('quantedge-theme');
                var theme = saved || 'dark';
                document.documentElement.setAttribute('data-theme', theme);
              } catch (e) {}
            `,
          }}
        />
      </head>
      <body className="font-body antialiased">{children}</body>
    </html>
  );
}
