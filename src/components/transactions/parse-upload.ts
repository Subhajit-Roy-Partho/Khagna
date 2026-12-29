// Browser-side parsing of everything the Upload sheet accepts. Only the normalised rows are ever sent to the server.
import { JSON_SCHEMA, load } from "js-yaml";
import { analyzeCsv, normalizeDate, parseAmount, toTransactions, type CsvFormat, type CsvMapping } from "@/lib/txn-csv";
import { looksLikeOfx, parseOfx, type OfxAccount, type SignMode } from "@/lib/txn-ofx";
import { looksLikeQif, parseQif, type DateOrder } from "@/lib/txn-qif";
import { MAX_FILE_BYTES, last4Digits, type ImportRow, type RowIssue } from "@/lib/txn-types";

export type Kind = "csv" | "ofx" | "qif" | "json" | "yaml" | "paste";

export type CsvState = { headers: string[]; rows: string[][]; lines: number[]; mapping: CsvMapping; flip: boolean; format: CsvFormat; cardCol: number; routeByCard: boolean };

export type Parsed = {
  kind: Kind;
  label: string;
  fileName: string;
  rows: ImportRow[];
  skipped: number;
  reasons: string[];
  /** one entry per unreadable row (capped to what the parsers keep): where it is and why */
  issues: RowIssue[];
  notes: string[];
  error?: string;
  csv?: CsvState;
  accounts?: OfxAccount[];
  /** the raw text, kept so options (sign, date order) can re-parse */
  text: string;
};

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const CARD_HEADERS = new Set(["card no", "card number", "card", "account", "account number", "account no", "acct", "acct number", "card last 4", "last 4", "last4", "card ending"]);

/** Column whose cells end in 4 digits (card number / account #). -1 when none. */
export function findCardColumn(headers: string[], rows: string[][]): number {
  for (let i = 0; i < headers.length; i++) {
    const h = norm(headers[i]);
    if (!CARD_HEADERS.has(h) && !/^(card|account|acct)( #| no| number| ending)?$/.test(h)) continue;
    const hit = rows.slice(0, 50).filter((r) => last4Digits(r[i] ?? "") !== "").length;
    if (hit > 0) return i;
  }
  return -1;
}

export function detectKind(text: string, fileName: string): Kind {
  const n = fileName.toLowerCase();
  if (n.endsWith(".ofx") || n.endsWith(".qfx") || looksLikeOfx(text)) return "ofx";
  if (n.endsWith(".qif") || looksLikeQif(text)) return "qif";
  const t = text.trimStart();
  if (n.endsWith(".json") || (/^[[{]/.test(t) && !n.endsWith(".csv"))) return "json";
  if (n.endsWith(".yaml") || n.endsWith(".yml") || /^transactions\s*:/m.test(t.slice(0, 2000))) return "yaml";
  return n ? "csv" : "paste";
}

const fail = (kind: Kind, label: string, fileName: string, text: string, error: string): Parsed => ({ kind, label, fileName, rows: [], skipped: 0, reasons: [], issues: [], notes: [], error, text });

/** Convert CSV rows (+ optional card column) to import rows, one row at a time so card values stay aligned. */
export function csvRows(s: CsvState): { rows: ImportRow[]; skipped: number; reasons: string[]; issues: RowIssue[] } {
  const rows: ImportRow[] = [];
  const reasons: string[] = [];
  const issues: RowIssue[] = [];
  let skipped = 0;
  s.rows.forEach((r, i) => {
    const t = toTransactions([r], s.mapping, s.flip, s.lines.length ? [s.lines[i] ?? 0] : undefined);
    if (!t.transactions.length) {
      skipped++;
      if (reasons.length < 5 && t.reasons[0]) reasons.push(t.reasons[0]);
      if (t.issues[0]) issues.push(t.issues[0]);
      return;
    }
    const row: ImportRow = { ...t.transactions[0] };
    if (s.routeByCard && s.cardCol >= 0) { const c = last4Digits(r[s.cardCol] ?? ""); if (c) row.card = c; }
    rows.push(row);
  });
  return { rows, skipped, reasons, issues };
}

export function parseCsvText(text: string, fileName: string, kind: Kind = "csv", prev?: CsvState): Parsed {
  let src = text;
  // pasted spreadsheet cells are tab separated: re-quote them as CSV
  // blank lines are kept so the line numbers in the issue list match the pasted text
  if (kind === "paste" && src.includes("\t")) {
    src = src.split(/\r?\n/).map((l) => (l.includes("\t") ? l.split("\t").map((c) => `"${c.replace(/"/g, '""')}"`).join(",") : l)).join("\n");
  }
  const a = analyzeCsv(src);
  if (!a.rows.length) return fail(kind, "CSV", fileName, text, "No data rows found. Each row needs a date, a description and an amount.");
  const cardCol = findCardColumn(a.headers, a.rows);
  const csv: CsvState = prev
    ? { ...prev }
    : { headers: a.headers, rows: a.rows, lines: a.lines, mapping: a.format.mapping, flip: a.format.flipSign, format: a.format, cardCol, routeByCard: cardCol >= 0 };
  const conv = csvRows(csv);
  const notes: string[] = [];
  if (a.format.confidence < 0.5) notes.push("Columns were guessed. Check the mapping below.");
  return { kind, label: kind === "paste" ? (a.format.headerless ? "Pasted rows" : `Pasted rows (${a.format.name})`) : `CSV (${a.format.name})`, fileName, ...conv, notes, csv, text };
}

export function parseOfxText(text: string, fileName: string, sign: SignMode): Parsed {
  const r = parseOfx(text, { sign });
  if (!r.ok) return fail("ofx", "OFX / QFX", fileName, text, r.error ?? "Could not read this OFX file.");
  const notes: string[] = [];
  if (r.strippedCredentials) notes.push("Sign-on and credential blocks in the file were ignored unread.");
  if (r.truncated) notes.push("The file has more rows than the limit; only the first part is shown.");
  return { kind: "ofx", label: "OFX / QFX", fileName, rows: r.rows, skipped: r.skipped, reasons: r.reasons, issues: r.issues, notes, accounts: r.accounts, text };
}

export function parseQifText(text: string, fileName: string, sign: SignMode, order: DateOrder): Parsed {
  const r = parseQif(text, { sign, dateOrder: order });
  if (!r.ok) return fail("qif", "QIF", fileName, text, r.error ?? "Could not read this QIF file.");
  const notes = [`Dates read as ${r.dateOrder === "dmy" ? "day/month" : "month/day"}.`];
  if (r.truncated) notes.push("The file has more rows than the limit; only the first part is shown.");
  return { kind: "qif", label: "QIF", fileName, rows: r.rows, skipped: r.skipped, reasons: r.reasons, issues: r.issues, notes, text };
}

/** JSON or YAML `transactions:` list, same row shape as the import endpoint (agents). */
export function parseStructured(text: string, fileName: string, kind: "json" | "yaml"): Parsed {
  let v: unknown;
  try {
    v = kind === "json" ? JSON.parse(text) : load(text, { schema: JSON_SCHEMA });
  } catch {
    return fail(kind, kind.toUpperCase(), fileName, text, `Could not parse this ${kind.toUpperCase()}.`);
  }
  const list = Array.isArray(v) ? v : v && typeof v === "object" ? ((v as Record<string, unknown>).transactions ?? (v as Record<string, unknown>).rows) : null;
  if (!Array.isArray(list)) return fail(kind, kind.toUpperCase(), fileName, text, "Expected a `transactions:` list.");
  const rows: ImportRow[] = [];
  const reasons: string[] = [];
  const issues: RowIssue[] = [];
  let skipped = 0;
  list.slice(0, 50_000).forEach((raw, idx) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    const posted_on = normalizeDate(String(o.posted_on ?? o.date ?? ""));
    const merchant = String(o.merchant ?? o.description ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    const amount = typeof o.amount === "number" ? o.amount : parseAmount(String(o.amount ?? ""));
    if (!posted_on || !merchant || !Number.isFinite(amount) || amount === 0) {
      skipped++;
      if (reasons.length < 5) reasons.push(!posted_on ? "bad date" : !merchant ? "no merchant" : "bad amount");
      if (issues.length < 500) issues.push({ at: `transaction ${idx + 1}`, reason: !posted_on ? "date is missing or not recognised" : !merchant ? "merchant is empty" : "amount is missing, not a number or zero" });
      return;
    }
    const row: ImportRow = { posted_on, merchant, amount: Math.round(amount * 100) / 100 };
    if (typeof o.category === "string" && o.category) row.category = o.category;
    if (typeof o.note === "string" && o.note) row.note = o.note.slice(0, 200);
    if (Array.isArray(o.labels)) row.labels = o.labels.map(String).slice(0, 10);
    if (o.card != null && o.card !== "") row.card = String(o.card);
    if (o.external_id != null && o.external_id !== "") row.external_id = String(o.external_id);
    rows.push(row);
  });
  return { kind, label: `${kind.toUpperCase()} transactions list`, fileName, rows, skipped, reasons, issues, notes: [], text };
}

export type Options = { sign: SignMode; dateOrder: DateOrder };

export function parseAny(text: string, fileName: string, opts: Options): Parsed {
  if (text.length > MAX_FILE_BYTES) return fail("csv", "File", fileName, "", "That file is larger than 5 MB.");
  if (!text.trim()) return fail("paste", "Empty", fileName, "", "Nothing to read. Choose a file or paste rows.");
  const kind = detectKind(text, fileName);
  switch (kind) {
    case "ofx": return parseOfxText(text, fileName, opts.sign);
    case "qif": return parseQifText(text, fileName, opts.sign, opts.dateOrder);
    case "json": case "yaml": return parseStructured(text, fileName, kind);
    default: return parseCsvText(text, fileName, kind);
  }
}
