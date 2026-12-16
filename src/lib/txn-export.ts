// CSV export of transactions with a spreadsheet formula-injection guard. Pure.

export const EXPORT_HEADER = ["date", "card", "merchant", "amount", "category", "labels", "note", "excluded"] as const;

/** Text cells starting with = + - @ (or tab / CR) get a leading apostrophe so spreadsheets do not run them as formulas. */
export function guardCell(v: unknown): string {
  const s = String(v ?? "");
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

/** RFC-4180 quoting. */
export function quoteCell(s: string): string {
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export type ExportRow = {
  posted_on: string;
  card_name: string;
  merchant: string;
  amount: number;
  category: string;
  labels: string[];
  note: string;
  excluded: number;
};

export function csvHeader(): string {
  return EXPORT_HEADER.join(",") + "\r\n";
}

/** One CSV line (with CRLF). The amount and date are numeric/ISO and are NOT guarded (a refund is legitimately -12.30). */
export function csvLine(r: ExportRow): string {
  return [
    r.posted_on,
    quoteCell(guardCell(r.card_name)),
    quoteCell(guardCell(r.merchant)),
    (Math.round(r.amount * 100) / 100).toFixed(2),
    quoteCell(guardCell(r.category)),
    quoteCell(guardCell(r.labels.join(";"))),
    quoteCell(guardCell(r.note)),
    r.excluded ? "1" : "0",
  ].join(",") + "\r\n";
}

export function toCsv(rows: ExportRow[]): string {
  return csvHeader() + rows.map(csvLine).join("");
}
