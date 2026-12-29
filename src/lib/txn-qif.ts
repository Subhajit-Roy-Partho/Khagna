// QIF parser. Pure and client-safe. Line based, linear time, no eval.
//   !Type:Bank | CCard | Cash | Oth A | Oth L   -> transaction sections (others, e.g. !Type:Cat, are skipped)
//   D date (many formats)  T/U amount  P payee  M memo  N number  ^ end of record
// QIF lists money OUT as negative (bank and credit card alike), so signs are flipped by default.
import { parseAmount } from "./txn-csv";
import { MAX_FILE_BYTES, isValidDate, type ImportRow, type RowIssue } from "./txn-types";
import type { SignMode } from "./txn-ofx";

export type DateOrder = "auto" | "mdy" | "dmy";
export type QifResult = {
  ok: boolean;
  error?: string;
  rows: ImportRow[];
  skipped: number;
  reasons: string[];
  /** one per skipped transaction ("transaction N" = its position in the file) */
  issues: RowIssue[];
  /** date order used for ambiguous a/b/yy dates */
  dateOrder: "mdy" | "dmy";
  flipped: boolean;
  truncated: boolean;
};
export const MAX_QIF_ROWS = 50_000;

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function mk(y: number, m: number, d: number): string {
  if (y < 100) y += y >= 70 ? 1900 : 2000;
  const s = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isValidDate(s) ? s : "";
}

type DateParts = { kind: "ymd"; y: number; m: number; d: number } | { kind: "ab"; a: number; b: number; y: number } | { kind: "named"; y: number; m: number; d: number };

/** Split a QIF date into numbers without deciding the a/b order. null when the shape is unknown. */
function splitDate(raw: string): DateParts | null {
  const s = raw.trim();
  if (!s || s.length > 30) return null;
  // Quicken: 12/ 5'26 (apostrophe = year 20xx), 1/ 5/2026, 5.12.26, 5-12-2026
  let m = /^(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*(?:'\s*(\d{2})|[/.-]\s*(\d{4}|\d{2}))$/.exec(s);
  if (m) {
    const y = m[3] !== undefined ? 2000 + +m[3] : +m[4];
    return { kind: "ab", a: +m[1], b: +m[2], y };
  }
  m = /^(\d{4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})$/.exec(s);
  if (m) return { kind: "ymd", y: +m[1], m: +m[2], d: +m[3] };
  m = /^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(s);
  if (m && MONTHS[m[1].toLowerCase().slice(0, 3)]) return { kind: "named", y: +m[3], m: MONTHS[m[1].toLowerCase().slice(0, 3)], d: +m[2] };
  m = /^(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})$/.exec(s);
  if (m && MONTHS[m[2].toLowerCase().slice(0, 3)]) return { kind: "named", y: +m[3], m: MONTHS[m[2].toLowerCase().slice(0, 3)], d: +m[1] };
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (m) return { kind: "ymd", y: +m[1], m: +m[2], d: +m[3] };
  return null;
}

function resolveDate(p: DateParts | null, order: "mdy" | "dmy"): string {
  if (!p) return "";
  if (p.kind !== "ab") return mk(p.y, p.m, p.d);
  return order === "mdy" ? mk(p.y, p.a, p.b) : mk(p.y, p.b, p.a);
}

/** Parse a single QIF date; ambiguous a/b/yy dates use `order` (default US month/day). */
export function parseQifDate(raw: string, order: "mdy" | "dmy" = "mdy"): string {
  return resolveDate(splitDate(raw), order);
}

export function looksLikeQif(text: string): boolean {
  return /^\s*!(?:type|account|option)/i.test(String(text ?? "").slice(0, 200));
}

const TX_TYPES = new Set(["bank", "ccard", "cash", "oth a", "oth l", "invst"]);

type Rec = { d: string; t: string; p: string; m: string; section: string; account: string };

export function parseQif(text: string, opts: { sign?: SignMode; dateOrder?: DateOrder } = {}): QifResult {
  const base: QifResult = { ok: false, rows: [], skipped: 0, reasons: [], issues: [], dateOrder: "mdy", flipped: true, truncated: false };
  let src = String(text ?? "");
  if (src.length > MAX_FILE_BYTES) return { ...base, error: "File is larger than 5 MB." };
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1);
  if (!looksLikeQif(src)) return { ...base, error: "This does not look like a QIF file (no !Type header)." };

  const recs: Rec[] = [];
  let section = "";
  let account = "";
  let inAccountList = false;
  let cur: Partial<Rec> = {};
  let truncated = false;
  const lines = src.split(/\r\n|\r|\n/);
  for (const line0 of lines) {
    const line = line0.trim();
    if (!line) continue;
    const c = line[0];
    const val = line.slice(1).trim();
    if (c === "!") {
      cur = {};
      const low = line.toLowerCase();
      if (low.startsWith("!account")) { inAccountList = true; section = ""; }
      else if (low.startsWith("!type:")) { inAccountList = false; section = low.slice(6).trim(); }
      else if (low.startsWith("!clear")) { inAccountList = false; }
      continue;
    }
    if (c === "^") {
      if (inAccountList) { if (cur.p) account = cur.p; }
      else if (TX_TYPES.has(section) && (cur.d !== undefined || cur.t !== undefined)) {
        if (recs.length >= MAX_QIF_ROWS) truncated = true;
        else recs.push({ d: cur.d ?? "", t: cur.t ?? "", p: cur.p ?? "", m: cur.m ?? "", section, account });
      }
      cur = {};
      continue;
    }
    if (inAccountList) { if (c === "N") cur.p = val.slice(0, 80); continue; }
    if (c === "D") cur.d = val;
    else if (c === "T" || (c === "U" && cur.t === undefined)) cur.t = val;
    else if (c === "P") cur.p = val;
    else if (c === "M") cur.m = val;
  }
  if (cur.d !== undefined && TX_TYPES.has(section) && !inAccountList) recs.push({ d: cur.d ?? "", t: cur.t ?? "", p: cur.p ?? "", m: cur.m ?? "", section, account }); // last record without ^

  // ambiguous date order: a first component > 12 can only be a day; a second component > 12 can only be a day
  let order: "mdy" | "dmy" = opts.dateOrder === "dmy" ? "dmy" : "mdy";
  const parts = recs.map((r) => splitDate(r.d));
  if (!opts.dateOrder || opts.dateOrder === "auto") {
    let aBig = 0, bBig = 0;
    for (const p of parts) if (p && p.kind === "ab") { if (p.a > 12) aBig++; if (p.b > 12) bBig++; }
    order = aBig > bBig ? "dmy" : "mdy";
  }

  const flip = opts.sign === "keep" ? false : true;
  const rows: ImportRow[] = [];
  const reasons: string[] = [];
  let skipped = 0;
  const issues: RowIssue[] = [];
  const bad = (why: string, i: number, detail: string) => {
    skipped++;
    if (reasons.length < 5 && !reasons.includes(why)) reasons.push(why);
    if (issues.length < 500) issues.push({ at: `transaction ${i + 1}`, reason: detail });
  };
  recs.forEach((r, i) => {
    const posted_on = resolveDate(parts[i], order);
    if (!posted_on) return bad("bad date", i, r.d ? `date "${r.d.slice(0, 40)}" is not a recognised date` : "date is missing");
    const a = parseAmount(r.t);
    if (!Number.isFinite(a) || Math.abs(a) >= 10_000_000) return bad("bad amount", i, r.t ? `amount "${r.t.slice(0, 40)}" is not a number` : "amount is missing");
    const amount = Math.round((flip ? -a : a) * 100) / 100 + 0;
    if (amount === 0) return bad("zero amount", i, "amount is zero");
    const merchant = (r.p || r.m).replace(/\s+/g, " ").trim().slice(0, 200);
    if (!merchant) return bad("no description", i, "payee and memo are empty");
    const row: ImportRow = { posted_on, merchant, amount };
    if (r.p && r.m && r.m !== r.p) row.note = r.m.replace(/\s+/g, " ").trim().slice(0, 200);
    rows.push(row);
  });
  if (!rows.length) return { ...base, error: recs.length ? `No usable transactions (${skipped} skipped: ${reasons.join(", ")}).` : "No transactions found in the file.", skipped, reasons, issues, dateOrder: order, flipped: flip };
  return { ok: true, rows, skipped, reasons, issues, dateOrder: order, flipped: flip, truncated };
}
