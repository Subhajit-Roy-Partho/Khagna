// Client-safe CSV import helpers for card transactions (no Node APIs).
//  - parseCsv: RFC-4180 parser (quotes, embedded commas/newlines, BOM, CRLF)
//  - detectFormat: recognises common issuer exports and guesses the sign convention
//  - toTransactions: rows + mapping -> normalised { posted_on, merchant, amount } list

import type { RowIssue } from "./txn-types";

export type CsvTable = { headers: string[]; rows: string[][] };

/**
 * RFC-4180 parser. Returns the records and, for each, the physical line it starts on (1-based, counting
 * newlines inside quoted fields). Blank records are dropped together with their line numbers.
 */
export function parseCsvRecordsWithLines(text: string): { records: string[][]; lines: number[] } {
  let s = String(text ?? "");
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  const out: string[][] = [];
  const starts: number[] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let any = false; // current record has content (distinguishes "" from an empty line)
  let line = 1;
  let recLine = 1;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (!any && field === "" && row.length === 0) recLine = line;
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else {
        field += c;
        if (c === "\n" || (c === "\r" && s[i + 1] !== "\n")) line++;
      }
      continue;
    }
    if (c === '"') { inQuotes = true; any = true; }
    else if (c === ",") { row.push(field); field = ""; any = true; }
    else if (c === "\r" || c === "\n") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      line++;
      if (any || field !== "") { row.push(field); out.push(row); starts.push(recLine); }
      row = []; field = ""; any = false;
    } else { field += c; any = true; }
  }
  if (any || field !== "") { row.push(field); out.push(row); starts.push(recLine); }
  const records: string[][] = [];
  const lines: number[] = [];
  out.forEach((r, i) => {
    if (r.some((x) => x.trim() !== "")) { records.push(r); lines.push(starts[i]); }
  });
  return { records, lines };
}

/** RFC-4180 parser. Returns all records (the first one is the header row for most files). */
export function parseCsvRecords(text: string): string[][] {
  return parseCsvRecordsWithLines(text).records;
}

/** Parse and split into headers + rows. Rows are padded/truncated to the header width. */
export function parseCsv(text: string): CsvTable {
  const recs = parseCsvRecords(text);
  if (!recs.length) return { headers: [], rows: [] };
  const [headers, ...rest] = recs;
  const w = headers.length;
  return { headers: headers.map((h) => h.trim()), rows: rest.map((r) => (r.length === w ? r : [...r, ...Array(Math.max(0, w - r.length)).fill("")].slice(0, w))) };
}

// ---------------------------------------------------------------------------
// Format detection
// ---------------------------------------------------------------------------

export type CsvMapping = {
  date: number;
  description: number;
  /** single signed amount column, or -1 when debit/credit columns are used */
  amount: number;
  debit: number; // -1 when unused
  credit: number; // -1 when unused
};

export type CsvFormat = {
  /** human name: "Chase", "American Express", "Capital One", "Citi", "Discover", "Generic" */
  name: string;
  mapping: CsvMapping;
  /** true when the file lists purchases as NEGATIVE amounts, so signs must be flipped to get purchases > 0 */
  flipSign: boolean;
  /** 0..1 */
  confidence: number;
  /** true when the first record was not a header and a synthetic Date/Description/Amount header was assumed */
  headerless?: boolean;
};

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function findCol(headers: string[], ...cands: string[]): number {
  const hs = headers.map(norm);
  for (const c of cands) {
    const i = hs.indexOf(c);
    if (i >= 0) return i;
  }
  return -1;
}
function findColLike(headers: string[], re: RegExp): number {
  return headers.map(norm).findIndex((h) => re.test(h));
}

/** Parse "$1,234.56", "(12.30)", "-12.30", "12.30-", "1.234,56"-free US style. NaN when not a number. */
export function parseAmount(raw: string): number {
  let s = String(raw ?? "").trim();
  if (!s) return NaN;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/-$/.test(s)) { neg = true; s = s.slice(0, -1); }
  s = s.replace(/[$€£\s,]/g, "");
  if (s.startsWith("-")) { neg = !neg; s = s.slice(1); }
  else if (s.startsWith("+")) s = s.slice(1);
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return NaN;
  const n = parseFloat(s);
  return neg ? -n : n;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function ymd(y: number, m: number, d: number): string {
  if (y < 100) y += y >= 70 ? 1900 : 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return "";
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return "";
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Normalise MM/DD/YYYY, M/D/YY, YYYY-MM-DD, YYYY/MM/DD, "Dec 3, 2026", "3 Dec 2026" to YYYY-MM-DD ("" when unparseable). */
export function normalizeDate(raw: string): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s);
  if (m) return ymd(+m[3], +m[1], +m[2]);
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(s);
  if (m) { const mo = MONTHS[m[1].toLowerCase().slice(0, m[1].toLowerCase().startsWith("sept") ? 4 : 3)]; return mo ? ymd(+m[3], mo, +m[2]) : ""; }
  m = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(s);
  if (m) { const mo = MONTHS[m[2].toLowerCase().slice(0, 3)]; return mo ? ymd(+m[3], mo, +m[1]) : ""; }
  return "";
}

function looksLikeDate(s: string): boolean {
  return normalizeDate(s) !== "";
}

/** Guess whether purchases are negative: true when negatives outnumber positives in the amount data. */
function guessFlip(rows: string[][], mapping: CsvMapping): boolean {
  if (mapping.amount < 0) return false; // debit/credit columns carry their own meaning
  let neg = 0, pos = 0;
  for (const r of rows.slice(0, 500)) {
    const n = parseAmount(r[mapping.amount] ?? "");
    if (Number.isNaN(n)) continue;
    if (n < 0) neg++; else if (n > 0) pos++;
  }
  return neg > pos;
}

/** Fallback mapping when only column contents are known: first date-like column, longest-text column, first numeric column. */
function inferFromContent(headers: string[], rows: string[][]): CsvMapping {
  const sample = rows.slice(0, 20);
  const nCols = headers.length;
  const score = (pred: (v: string) => boolean) => Array.from({ length: nCols }, (_, c) => sample.filter((r) => pred(r[c] ?? "")).length);
  const dateScore = score(looksLikeDate);
  const numScore = score((v) => !Number.isNaN(parseAmount(v)) && !looksLikeDate(v) && /[.\d]/.test(v));
  const date = Math.max(0, dateScore.indexOf(Math.max(...dateScore)));
  const textLen = Array.from({ length: nCols }, (_, c) => sample.reduce((s, r) => s + (c === date ? 0 : String(r[c] ?? "").replace(/[\d\s.,$()-]/g, "").length), 0));
  const description = Math.max(0, textLen.indexOf(Math.max(...textLen)));
  let amount = -1;
  for (let c = nCols - 1; c >= 0; c--) if (c !== date && c !== description && numScore[c] > 0 && (amount < 0 || numScore[c] > numScore[amount])) amount = c;
  return { date, description, amount, debit: -1, credit: -1 };
}

/**
 * Recognise an issuer export from its header row. `rows` (data rows) is only used to guess the sign convention.
 * Pass the headers exactly as parsed. For files with NO header row call `detectHeaderless` first via `analyzeCsv`.
 */
export function detectFormat(headers: string[], rows: string[][]): CsvFormat {
  const h = headers.map(norm);
  const has = (...n: string[]) => n.every((x) => h.includes(x));
  const withFlip = (name: string, mapping: CsvMapping, confidence: number, flipOverride?: boolean): CsvFormat => ({
    name, mapping, confidence, flipSign: flipOverride ?? guessFlip(rows, mapping),
  });
  const M = (date: number, description: number, amount: number, debit = -1, credit = -1): CsvMapping => ({ date, description, amount, debit, credit });

  // Chase: Transaction Date, Post Date, Description, Category, Type, Amount (purchases negative)
  if (has("transaction date", "post date", "description", "amount")) {
    return withFlip("Chase", M(findCol(headers, "transaction date"), findCol(headers, "description"), findCol(headers, "amount")), 0.95, true);
  }
  // Capital One: Transaction Date, Posted Date, Card No., Description, Category, Debit, Credit
  if (has("transaction date", "description", "debit", "credit") || (has("posted date", "debit", "credit") && findCol(headers, "description") >= 0)) {
    const c = findCol(headers, "transaction date");
    return withFlip("Capital One", M(c >= 0 ? c : findCol(headers, "posted date"), findCol(headers, "description"), -1, findCol(headers, "debit"), findCol(headers, "credit")), 0.92);
  }
  // Citi: Status, Date, Description, Debit, Credit
  if (has("date", "description", "debit", "credit")) {
    return withFlip(has("status") ? "Citi" : "Generic (debit/credit)", M(findCol(headers, "date"), findCol(headers, "description"), -1, findCol(headers, "debit"), findCol(headers, "credit")), has("status") ? 0.92 : 0.8);
  }
  // Discover: Trans. Date, Post Date, Description, Amount, Category (purchases positive)
  if (has("trans date", "post date", "description", "amount")) {
    return withFlip("Discover", M(findCol(headers, "trans date"), findCol(headers, "description"), findCol(headers, "amount")), 0.92, false);
  }
  // Amex: Date, Description, (Card Member, Account #,) Amount (purchases positive)
  if (has("date", "description", "amount") && (h.includes("card member") || h.includes("account"))) {
    return withFlip("American Express", M(findCol(headers, "date"), findCol(headers, "description"), findCol(headers, "amount")), 0.9, false);
  }
  // Bank of America credit-card export: Posted Date, Reference Number, Payee, Address, Amount
  if (has("posted date", "payee", "amount")) {
    return withFlip("Bank of America", M(findCol(headers, "posted date"), findCol(headers, "payee"), findCol(headers, "amount")), 0.85);
  }
  // Generic Date / Description / Amount (also Wells Fargo style once a header is supplied)
  const date = findCol(headers, "date", "transaction date", "posted date", "post date", "trans date", "posting date");
  const desc = findCol(headers, "description", "merchant", "payee", "name", "memo", "details", "transaction description");
  const amt = findCol(headers, "amount", "transaction amount", "amt", "value");
  if (date >= 0 && desc >= 0 && amt >= 0) {
    return withFlip("Generic (Date / Description / Amount)", M(date, desc, amt), 0.7);
  }
  const d2 = date >= 0 ? date : findColLike(headers, /date/);
  const e2 = desc >= 0 ? desc : findColLike(headers, /desc|merchant|payee|memo|name/);
  const a2 = amt >= 0 ? amt : findColLike(headers, /amount|amt/);
  if (d2 >= 0 && e2 >= 0 && a2 >= 0) return withFlip("Generic (guessed columns)", M(d2, e2, a2), 0.5);
  const m = inferFromContent(headers, rows);
  return withFlip("Unknown (guessed from content)", m, 0.2);
}

/**
 * Parse a CSV file's text in one go: handles header-less exports (Bank of America checking,
 * Wells Fargo: "12/03/2026","-84.12","*","","COSTCO WHSE #123") by treating row 1 as data.
 */
export function analyzeCsv(text: string): { headers: string[]; rows: string[][]; lines: number[]; format: CsvFormat } {
  const parsed = parseCsvRecordsWithLines(text);
  const recs = parsed.records;
  if (!recs.length) return { headers: [], rows: [], lines: [], format: detectFormat([], []) };
  const width = Math.max(...recs.map((r) => r.length));
  const padded = recs.map((r) => (r.length === width ? r : [...r, ...Array(width - r.length).fill("")]));
  const first = padded[0];
  const headerless = looksLikeDate(first[0] ?? "") || first.some((v) => looksLikeDate(v));
  if (headerless) {
    const headers = Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
    const rows = padded;
    const mapping = inferFromContent(headers, rows);
    return { headers, rows, lines: parsed.lines, format: { name: "Header-less (Bank of America / Wells Fargo style)", mapping, flipSign: guessFlip(rows, mapping), confidence: 0.4, headerless: true } };
  }
  const headers = first.map((x) => x.trim());
  const rows = padded.slice(1);
  return { headers, rows, lines: parsed.lines.slice(1), format: detectFormat(headers, rows) };
}

// ---------------------------------------------------------------------------
// Rows -> transactions
// ---------------------------------------------------------------------------

export type ParsedTxn = { posted_on: string; merchant: string; amount: number };
export type ToTransactionsResult = { transactions: ParsedTxn[]; skipped: number; reasons: string[]; issues: RowIssue[] };

const clip = (s: string) => (s.length > 40 ? `${s.slice(0, 40)}...` : s);

/**
 * Convert data rows to transactions with purchases POSITIVE and refunds/payments NEGATIVE
 * (the Txn convention). `flipSign` negates single-column amounts (Chase-style files).
 * Debit/credit layouts: debit = purchase (+), credit = refund/payment (-).
 * Rows with an unparseable date or amount are counted in `skipped` and listed in `issues`
 * ("line N" when `lines` (the file line of each row) is given, else "row N").
 */
export function toTransactions(rows: string[][], mapping: CsvMapping, flipSign: boolean, lines?: number[]): ToTransactionsResult {
  const transactions: ParsedTxn[] = [];
  const reasons: string[] = [];
  const issues: RowIssue[] = [];
  let skipped = 0;
  rows.forEach((r, idx) => {
    const dateRaw = String(r[mapping.date] ?? "").trim();
    const posted_on = normalizeDate(dateRaw);
    const merchant = String(r[mapping.description] ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    let amount = NaN;
    let amountRaw = "";
    if (mapping.amount >= 0) {
      amountRaw = String(r[mapping.amount] ?? "").trim();
      amount = parseAmount(amountRaw);
      if (flipSign && !Number.isNaN(amount)) amount = -amount;
    } else {
      const dRaw = mapping.debit >= 0 ? String(r[mapping.debit] ?? "").trim() : "";
      const cRaw = mapping.credit >= 0 ? String(r[mapping.credit] ?? "").trim() : "";
      amountRaw = [dRaw, cRaw].filter(Boolean).join(" / ");
      const d = mapping.debit >= 0 ? parseAmount(dRaw) : NaN;
      const c = mapping.credit >= 0 ? parseAmount(cRaw) : NaN;
      if (!Number.isNaN(d) && d !== 0) amount = Math.abs(d);
      else if (!Number.isNaN(c) && c !== 0) amount = -Math.abs(c);
    }
    if (!posted_on || Number.isNaN(amount) || amount === 0 || !merchant) {
      skipped++;
      if (reasons.length < 5) reasons.push(!posted_on ? "bad date" : !merchant ? "no description" : "bad amount");
      const why = !posted_on
        ? (dateRaw ? `date "${clip(dateRaw)}" is not a recognised date` : "date is empty")
        : !merchant ? "description is empty"
        : Number.isNaN(amount) ? (amountRaw ? `amount "${clip(amountRaw)}" is not a number` : "amount is empty")
        : "amount is zero";
      issues.push({ at: lines?.[idx] !== undefined ? `line ${lines[idx]}` : `row ${idx + 1}`, reason: why });
      return;
    }
    transactions.push({ posted_on, merchant, amount: Math.round(amount * 100) / 100 });
  });
  return { transactions, skipped, reasons, issues };
}
