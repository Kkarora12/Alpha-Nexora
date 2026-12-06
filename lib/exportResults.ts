import { ScanResult } from "@/types";

const COLUMNS: { header: string; get: (r: ScanResult) => string | number }[] = [
  { header: "Stock Name", get: (r) => r.stock.name },
  { header: "Symbol", get: (r) => r.stock.symbol },
  { header: "Current Price", get: (r) => r.stock.ltp },
  { header: "Signal", get: (r) => r.signal },
  { header: "Entry Price", get: (r) => r.entry },
  { header: "Stop Loss", get: (r) => r.stopLoss },
  { header: "Target", get: (r) => r.target },
  { header: "Confidence Score", get: (r) => r.confidence },
  { header: "Historical Edge Hit Rate %", get: (r) => r.historicalEdge?.hitRate ?? "" },
  { header: "Historical Edge Sample Size", get: (r) => r.historicalEdge?.occurrences ?? "" },
  { header: "Historical Edge Avg Return %", get: (r) => r.historicalEdge?.avgReturnPct ?? "" },
  { header: "Strategy Used", get: (r) => r.strategyUsed },
  { header: "Reason", get: (r) => r.reason },
  { header: "Entry Timing", get: (r) => r.entryTiming },
  { header: "Exit Timing", get: (r) => r.exitTiming },
  { header: "Risk/Reward", get: (r) => r.riskReward },
  { header: "Timeframe", get: (r) => r.timeframe },
  { header: "Scan Time", get: (r) => r.time },
];

function buildRows(results: ScanResult[]) {
  return results.map((r) => COLUMNS.map((c) => c.get(r)));
}

/**
 * Spreadsheet apps execute text cells that start with = + - @ (or tab/CR) as
 * formulas ("CSV injection"). Every string here originates from data feeds, so
 * neutralise those with a leading apostrophe. Numbers are left untouched.
 */
export function neutralizeFormula(value: string | number): string | number {
  if (typeof value === "number") return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // revoking immediately can cancel the download in some browsers
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Exported for tests. Builds CSV text (CRLF rows, quoted where needed, formulas neutralised). */
export function buildCSV(results: ScanResult[]): string {
  const headers = COLUMNS.map((c) => c.header);
  const escape = (v: string | number) => {
    const s = String(neutralizeFormula(v));
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers, ...buildRows(results)].map((row) => row.map(escape).join(",")).join("\r\n");
}

export function exportToCSV(results: ScanResult[]) {
  // UTF-8 BOM so Excel decodes the em-dashes / middle dots in the reasons correctly
  const blob = new Blob(["\uFEFF" + buildCSV(results)], { type: "text/csv;charset=utf-8;" });
  downloadBlob(blob, `market-scan-${Date.now()}.csv`);
}

/** Exported for tests. */
export async function buildExcelBlob(results: ScanResult[]): Promise<Blob> {
  const { default: writeXlsxFile } = await import("write-excel-file/universal");
  const header = COLUMNS.map((c) => ({ value: c.header, fontWeight: "bold" as const }));
  const rows = buildRows(results).map((row) =>
    row.map((v) => (typeof v === "number" ? { value: v } : { value: String(neutralizeFormula(v)), type: String })) 
  );
  return writeXlsxFile([header, ...rows], { sheet: "Scan Results" }).toBlob();
}

export async function exportToExcel(results: ScanResult[]) {
  downloadBlob(await buildExcelBlob(results), `market-scan-${Date.now()}.xlsx`);
}
