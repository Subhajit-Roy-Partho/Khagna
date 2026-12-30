// Deterministic file detection and parsing for the import page and POST /api/wallet/upload (docs/29).
// Pure (no DB, no Node APIs, no LLM): format, card or bank account, institution, last four digits, rows.
import { analyzeCsv, normalizeDate, parseAmount, parseCsvRecords, toTransactions, type CsvMapping } from "../txn-csv";
import { looksLikeOfx, parseOfx } from "../txn-ofx";
import { looksLikeQif, parseQif } from "../txn-qif";
import { categorizeMerchant } from "../txn-categorize";

export type FileKind = "card" | "account" | "unknown";
export type ImportFormat = "chase-card" | "chase-checking" | "capitalone-card" | "capitalone-bank" | "usbank" | "amex" | "csv" | "ofx" | "qif" | "unknown";

/** Card rows: purchases positive, payments/refunds negative. Bank rows: money in positive, money out negative. */
export type NormRow = {
  date: string;
  description: string;
  amount: number;
  /** category taken from the file or implied by it; "" = let the app decide */
  category: string;
  kind: string;
  balance_after?: number | null;
  external_id?: string;
  /** card payments: stored, but left out of spending analysis */
  excluded?: 1;
};

export type ParsedGroup = {
  /** stable id of this group inside the file (a file can hold several accounts) */
  key: string;
  format: ImportFormat;
  formatName: string;
  kind: FileKind;
  institution: string;
  last4: string;
  accountType: "checking" | "savings" | "cd";
  rows: NormRow[];
  skipped: number;
  reasons: string[];
  /** latest running balance found in the file */
  balance: { amount: number; as_of: string } | null;
  headers: string[];
  mapping: CsvMapping | null;
  flipped: boolean;
  /** columns were guessed: let the user check them */
  needsMapping: boolean;
};

export type DetectOptions = {
  /** force card or bank account (an "unknown" file, or a wrong guess) */
  kind?: "card" | "account";
  mapping?: CsvMapping;
  /** reverse the sign of every amount, after all conventions were applied */
  flip?: boolean;
};

export type DetectResult = { ok: true; groups: ParsedGroup[] } | { ok: false; error: string };

export const MAX_UPLOAD_CHARS = 2_000_000;
export const MAX_UPLOAD_ROWS = 5000;

const r2 = (n: number) => Math.round(n * 100) / 100;
const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const clean = (s: unknown) => String(s ?? "").replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);

const INSTITUTIONS: [RegExp, string][] = [
  [/chase/i, "Chase"],
  [/amex|american[ _-]?express/i, "American Express"],
  [/capital[ _-]?one/i, "Capital One"],
  [/citi(bank)?(?![a-z])/i, "Citi"],
  [/discover/i, "Discover"],
  [/bofa|bank[ _-]?of[ _-]?america/i, "Bank of America"],
  [/wells[ _-]?fargo/i, "Wells Fargo"],
  [/u\.?s\.?[ _-]?bank/i, "US Bank"],
  [/sofi/i, "SoFi"],
  [/ally/i, "Ally"],
  [/marcus|goldman/i, "Goldman Sachs"],
  [/apple/i, "Apple"],
];

export function institutionFrom(text: string): string {
  return INSTITUTIONS.find(([re]) => re.test(text))?.[1] ?? "";
}

/** Last four digits named in a file name. Only explicit patterns: a bare 4-digit group is usually a year. */
export function last4FromName(name: string): string {
  const base = name.replace(/\.[a-z0-9]+$/i, "");
  const patterns = [
    /chase(\d{4})(?!\d)/i,
    /(?:x{2,}|\*{1,}|•{1,}|\.{3}|…)[ _-]?(\d{4})(?!\d)/i,
    /(?:ending(?:[ _-]?in)?|last[ _-]?4|acct|account|card|checking|savings)[ _#-]{0,3}(\d{4})(?![\d/]|-\d)/i,
    /^[a-z][a-z ]*?(\d{4})[_ -](?:activity|transactions|statement)/i,
  ];
  for (const re of patterns) {
    const m = re.exec(base);
    // "account_2026" is a year, not an account
    if (m && !(/^20[2-3]\d$/.test(m[1]) && !/chase|x{2}|\*|ending|last/i.test(m[0]))) return m[1];
  }
  return "";
}

// ---------------------------------------------------------------- category / kind hints

const CHASE_CATEGORY: Record<string, string> = {
  "food drink": "dining", groceries: "grocery", gas: "fuel", travel: "travel", shopping: "shopping", home: "shopping",
  "bills utilities": "utilities", entertainment: "entertainment",
};

const PAYMENT_RE = /payment\s*-?\s*thank|autopay|automatic payment|online payment|mobile payment|(mobile|online) pymt|payment received|electronic payment/i;
const CARD_PAY_RE = /payment to .*card|credit ?crd|creditcard|card ?(e-?)?pay(ment)?|epay|autopay|applecard|amex|discover .*pay|capital one .*p(y)?mt|citi ?card|barclaycard/i;
const TRANSFER_RE = /zelle|(to|from) 360 |transfer|venmo|cash app|wire|xfer|quickpay|to sav|from sav|to chk|from chk/i;
const PAYROLL_RE = /payroll|direct ?dep|salary|paycheck|dir dep/i;
const INTEREST_RE = /interest (paid|payment|earned|charge)|purchase interest|^interest\b/i;
const FEE_RE = /\b(fee|fees|service charge|overdraft|nsf)\b/i;

/** Category and kind of one bank transaction, from the file's type column and the description. */
export function bankHints(description: string, amount: number, type = ""): { category: string; kind: string } {
  const t = type.toUpperCase();
  let kind = amount > 0 ? "deposit" : "withdrawal";
  let category = "";
  if (t === "DEBIT_CARD" || t === "POS") kind = "debit_card";
  else if (t === "ATM") kind = "atm";
  else if (t.startsWith("CHECK_PAID") || t === "CHECK") kind = amount < 0 ? "check" : "deposit";
  else if (t.startsWith("FEE") || t === "SRVCHG") kind = "fee";
  else if (t === "INT") kind = "interest";
  else if (t === "LOAN_PMT" || t.startsWith("BILLPAY") || t === "PAYMENT") kind = "payment";
  else if (/XFER|TRANSFER|QUICKPAY|PARTNERFI|WIRE/.test(t)) { kind = "transfer"; category = "transfer"; }

  if (INTEREST_RE.test(description)) { kind = "interest"; category = amount > 0 ? "income" : "fees"; }
  else if (kind === "fee" || (amount < 0 && FEE_RE.test(description))) { kind = "fee"; category = "fees"; }
  else if (amount > 0 && PAYROLL_RE.test(description)) { kind = "deposit"; category = "income"; }
  else if (amount < 0 && CARD_PAY_RE.test(description)) { kind = "transfer"; category = "transfer"; }
  else if (TRANSFER_RE.test(description)) { kind = "transfer"; category = "transfer"; }
  return { category, kind };
}

function cardRow(date: string, description: string, amount: number, type = "", fileCategory = ""): NormRow {
  const t = type.toLowerCase();
  let kind = amount > 0 ? "purchase" : "refund";
  if (t === "payment" || (amount < 0 && PAYMENT_RE.test(description))) kind = "payment";
  else if (t === "fee" || /\b(late fee|annual (membership )?fee|foreign transaction fee|returned payment fee)\b/i.test(description)) kind = "fee";
  else if (/interest charge|purchase interest/i.test(description)) kind = "interest";
  else if (t === "return" || t === "refund") kind = "refund";
  let category = CHASE_CATEGORY[norm(fileCategory)] ?? "";
  if (!category && /health/i.test(fileCategory) && categorizeMerchant(description).category === "pharmacy") category = "pharmacy";
  return { date, description, amount: r2(amount), category, kind, ...(kind === "payment" ? { excluded: 1 as const } : {}) };
}

// ---------------------------------------------------------------- CSV

function group(p: Partial<ParsedGroup> & Pick<ParsedGroup, "format" | "formatName" | "kind" | "rows">): ParsedGroup {
  return { key: "0", institution: "", last4: "", accountType: "checking", skipped: 0, reasons: [], balance: null, headers: [], mapping: null, flipped: false, needsMapping: false, ...p };
}

function skipper() {
  const s = { skipped: 0, reasons: [] as string[] };
  return Object.assign(s, {
    bad(why: string) {
      s.skipped++;
      if (s.reasons.length < 5 && !s.reasons.includes(why)) s.reasons.push(why);
    },
  });
}

function latestBalance(rows: NormRow[], newestFirst: boolean): ParsedGroup["balance"] {
  let best: NormRow | null = null;
  for (const r of rows) {
    if (r.balance_after === null || r.balance_after === undefined) continue;
    // same day: the row the bank lists first is the newest when the file runs newest first
    if (!best || r.date > best.date || (r.date === best.date && !newestFirst)) best = r;
  }
  return best ? { amount: best.balance_after as number, as_of: best.date } : null;
}

const isNewestFirst = (rows: NormRow[]) => rows.length < 2 || rows[0].date >= rows[rows.length - 1].date;

function chaseCard(recs: string[][], at: (n: string) => number): ParsedGroup {
  const sk = skipper();
  const rows: NormRow[] = [];
  for (const r of recs.slice(1)) {
    const date = normalizeDate(r[at("transaction date")] ?? "");
    const raw = parseAmount(r[at("amount")] ?? "");
    const desc = clean(r[at("description")]);
    if (!date) { sk.bad("bad date"); continue; }
    if (!Number.isFinite(raw) || raw === 0) { sk.bad("bad amount"); continue; }
    if (!desc) { sk.bad("no description"); continue; }
    rows.push(cardRow(date, desc, -raw, at("type") >= 0 ? r[at("type")] ?? "" : "", at("category") >= 0 ? r[at("category")] ?? "" : ""));
  }
  return group({ format: "chase-card", formatName: "Chase card activity", kind: "card", institution: "Chase", rows, skipped: sk.skipped, reasons: sk.reasons, flipped: true });
}

function chaseChecking(recs: string[][], at: (n: string) => number): ParsedGroup {
  const sk = skipper();
  const rows: NormRow[] = [];
  for (const r of recs.slice(1)) {
    const date = normalizeDate(r[at("posting date")] ?? "");
    const amount = parseAmount(r[at("amount")] ?? "");
    const desc = clean(r[at("description")]);
    if (!date) { sk.bad("bad date"); continue; }
    if (!Number.isFinite(amount) || amount === 0) { sk.bad("bad amount"); continue; }
    if (!desc) { sk.bad("no description"); continue; }
    const bal = at("balance") >= 0 ? parseAmount(r[at("balance")] ?? "") : NaN;
    rows.push({ date, description: desc, amount: r2(amount), ...bankHints(desc, amount, clean(r[at("type")])), balance_after: Number.isFinite(bal) ? r2(bal) : null });
  }
  return group({ format: "chase-checking", formatName: "Chase bank account activity", kind: "account", institution: "Chase", rows, balance: latestBalance(rows, isNewestFirst(rows)), skipped: sk.skipped, reasons: sk.reasons });
}

const CAPITAL_ONE_CATEGORY: Record<string, string> = {
  dining: "dining", "gas automotive": "fuel", "other travel": "travel", airfare: "travel", lodging: "travel",
  "car rental": "travel", entertainment: "entertainment", "phone cable": "utilities", utilities: "utilities",
};

/** Capital One cards (also the Discover card it shows): Debit is a purchase, Credit a payment or statement credit. */
function capitalOneCard(recs: string[][], at: (n: string) => number): ParsedGroup[] {
  const sk = skipper();
  const byCard = new Map<string, NormRow[]>();
  for (const r of recs.slice(1)) {
    const date = normalizeDate(r[at("transaction date")] ?? "");
    const debit = parseAmount(r[at("debit")] ?? "");
    const credit = parseAmount(r[at("credit")] ?? "");
    const amount = Number.isFinite(debit) && debit !== 0 ? debit : Number.isFinite(credit) ? -credit : NaN;
    const desc = clean(r[at("description")]);
    if (!date) { sk.bad("bad date"); continue; }
    if (!Number.isFinite(amount) || amount === 0) { sk.bad("bad amount"); continue; }
    if (!desc) { sk.bad("no description"); continue; }
    const row = cardRow(date, desc, amount);
    row.category = CAPITAL_ONE_CATEGORY[norm(r[at("category")] ?? "")] ?? "";
    // rewards redeemed and referral bonuses are not refunds of spending
    if (amount < 0 && /cashback bonus|referral bonus|redemption/i.test(desc)) row.excluded = 1;
    const key = String(r[at("card no")] ?? "").replace(/\D/g, "").slice(-4);
    const list = byCard.get(key);
    if (list) list.push(row); else byCard.set(key, [row]);
  }
  if (!byCard.size) byCard.set("", []);
  return [...byCard].map(([l4, rows]) =>
    group({ key: l4 || "0", format: "capitalone-card", formatName: "Capital One card activity", kind: "card", institution: "Capital One", last4: l4, rows, skipped: sk.skipped, reasons: sk.reasons, flipped: false }),
  );
}

/** Capital One bank accounts: amounts are unsigned, the Transaction Type column (Debit / Credit) gives the direction. */
function capitalOneBank(recs: string[][], at: (n: string) => number): ParsedGroup {
  const sk = skipper();
  const rows: NormRow[] = [];
  let last4 = "";
  for (const r of recs.slice(1)) {
    const date = normalizeDate(r[at("transaction date")] ?? "");
    const raw = parseAmount(r[at("transaction amount")] ?? "");
    const type = norm(r[at("transaction type")] ?? "");
    const desc = clean(r[at("transaction description")]);
    if (!date) { sk.bad("bad date"); continue; }
    if (!Number.isFinite(raw) || raw === 0 || (type !== "debit" && type !== "credit")) { sk.bad("bad amount"); continue; }
    if (!desc) { sk.bad("no description"); continue; }
    const amount = r2(type === "debit" ? -Math.abs(raw) : Math.abs(raw));
    const bal = parseAmount(r[at("balance")] ?? "");
    rows.push({ date, description: desc, amount, ...bankHints(desc, amount), balance_after: Number.isFinite(bal) ? r2(bal) : null });
    last4 ||= String(r[at("account number")] ?? "").replace(/\D/g, "").slice(-4);
  }
  return group({ format: "capitalone-bank", formatName: "Capital One bank account activity", kind: "account", institution: "Capital One", last4, rows, balance: latestBalance(rows, isNewestFirst(rows)), skipped: sk.skipped, reasons: sk.reasons });
}

/** U.S. Bank cards and accounts share one layout: money out (a purchase) is negative. */
function usBank(recs: string[][], at: (n: string) => number, fileName: string, asked?: "card" | "account"): ParsedGroup {
  const sk = skipper();
  const kind = asked ?? (/credit card/i.test(fileName) ? "card" : "account");
  const rows: NormRow[] = [];
  for (const r of recs.slice(1)) {
    const date = normalizeDate(r[at("date")] ?? "");
    const amount = parseAmount(r[at("amount")] ?? "");
    const desc = clean(r[at("name")]);
    if (!date) { sk.bad("bad date"); continue; }
    if (!Number.isFinite(amount) || amount === 0) { sk.bad("bad amount"); continue; }
    if (!desc) { sk.bad("no description"); continue; }
    if (kind === "card") {
      const row = cardRow(date, desc, r2(-amount));
      // cash-back credits are rewards, not refunds of spending
      if (amount > 0 && /cash-?back/i.test(desc)) row.excluded = 1;
      rows.push(row);
    } else rows.push({ date, description: desc, amount: r2(amount), ...bankHints(desc, amount), balance_after: null });
  }
  return group({ format: "usbank", formatName: "U.S. Bank activity", kind, institution: "U.S. Bank", last4: last4FromName(fileName), rows, skipped: sk.skipped, reasons: sk.reasons });
}

/** American Express cards: Date, Description, Amount (optionally more columns); a charge is positive. */
function amex(recs: string[][], at: (n: string) => number): ParsedGroup {
  const sk = skipper();
  const rows: NormRow[] = [];
  for (const r of recs.slice(1)) {
    const date = normalizeDate(r[at("date")] ?? "");
    const amount = parseAmount(r[at("amount")] ?? "");
    const desc = clean(r[at("description")]);
    if (!date) { sk.bad("bad date"); continue; }
    if (!Number.isFinite(amount) || amount === 0) { sk.bad("bad amount"); continue; }
    if (!desc) { sk.bad("no description"); continue; }
    rows.push(cardRow(date, desc, r2(amount)));
  }
  return group({ format: "amex", formatName: "American Express activity", kind: "card", institution: "American Express", rows, skipped: sk.skipped, reasons: sk.reasons });
}

/** The three columns alone are too common to claim: ask for Amex's payment wording or its name on the file. */
function looksAmex(recs: string[][], at: (n: string) => number, fileName: string) {
  return /amex|american.?express/i.test(fileName) || recs.slice(1).some((r) => /^(mobile|online|electronic) payment - thank you/i.test((r[at("description")] ?? "").trim()) && parseAmount(r[at("amount")] ?? "") < 0);
}

function genericCsv(text: string, fileName: string, opts: DetectOptions): ParsedGroup[] {
  const a = analyzeCsv(text);
  if (!a.rows.length) return [];
  const mapping = opts.mapping ?? a.format.mapping;
  const h = a.headers.map(norm);
  const has = (re: RegExp) => h.some((x) => re.test(x));
  let kind: FileKind = "unknown";
  if (/checking|savings|bank|deposit/i.test(fileName) || has(/^(balance|running bal|posting date|check number|check or slip)/)) kind = "account";
  if (/card|credit|amex|visa|master/i.test(fileName) || has(/^(card member|card no|category)/) || /American Express|Capital One|Discover/.test(a.format.name)) kind = kind === "account" && !/card|credit/i.test(fileName) ? "account" : "card";
  if (opts.kind) kind = opts.kind;
  const isAccount = kind === "account";
  const balCol = h.findIndex((x) => x === "balance" || x === "running bal" || x === "running balance");
  const cardCol = h.findIndex((x) => x === "card no" || x === "account" || x === "account number");

  const sk = skipper();
  const byCard = new Map<string, NormRow[]>();
  for (const r of a.rows) {
    let row: NormRow | null = null;
    // bank files already list money in as positive; card files are turned into purchases-positive
    const one = toTransactions([r], mapping, isAccount ? false : a.format.flipSign).transactions[0];
    if (!one) { sk.bad(!normalizeDate(r[mapping.date] ?? "") ? "bad date" : !clean(r[mapping.description]) ? "no description" : "bad amount"); continue; }
    // debit/credit columns come out as purchase-positive: a bank debit is money out
    const amount = isAccount && mapping.amount < 0 ? -one.amount : one.amount;
    if (isAccount) {
      const bal = balCol >= 0 ? parseAmount(r[balCol] ?? "") : NaN;
      row = { date: one.posted_on, description: one.merchant, amount, ...bankHints(one.merchant, amount), balance_after: Number.isFinite(bal) ? r2(bal) : null };
    } else row = cardRow(one.posted_on, one.merchant, amount);
    const digits = cardCol >= 0 ? String(r[cardCol] ?? "").replace(/\D/g, "") : "";
    const key = digits.length >= 4 ? digits.slice(-4) : "";
    const list = byCard.get(key);
    if (list) list.push(row); else byCard.set(key, [row]);
  }
  if (!byCard.size) byCard.set("", []);
  return [...byCard].map(([l4, rows]) =>
    group({
      key: l4 || "0", format: a.format.confidence >= 0.8 ? "csv" : "unknown",
      formatName: opts.mapping ? "CSV with your column choice" : a.format.confidence >= 0.8 ? `${a.format.name} CSV` : "Unrecognised CSV (columns guessed)",
      kind, last4: l4, rows, balance: isAccount ? latestBalance(rows, isNewestFirst(rows)) : null,
      institution: /Generic|Unknown|Header/.test(a.format.name) ? "" : a.format.name,
      headers: a.headers, mapping, flipped: isAccount ? false : a.format.flipSign,
      needsMapping: !opts.mapping && a.format.confidence < 0.8, skipped: sk.skipped, reasons: sk.reasons,
    }),
  );
}

// ---------------------------------------------------------------- OFX / QIF

function ofxGroups(text: string, opts: DetectOptions): ParsedGroup[] | string {
  const savings = /<ACCTTYPE>\s*(SAVINGS|MONEYMRKT|CD)/i.test(text);
  const auto = parseOfx(text);
  if (!auto.ok) return auto.error ?? "Could not read the OFX file.";
  // bank statements keep the file's own signs (money out negative); only card accounts are turned around
  const native = parseOfx(text, { sign: "keep" });
  return auto.accounts.map((acc) => {
    const kind: FileKind = opts.kind ?? (acc.kind === "bank" ? "account" : acc.kind === "credit" ? "card" : "unknown");
    const src = kind === "account" ? native : auto;
    const rows = src.rows
      .filter((r) => (r.card ?? "") === acc.last4)
      .map((r): NormRow => {
        const row = kind === "account"
          ? { date: r.posted_on, description: r.merchant, amount: r.amount, ...bankHints(r.merchant, r.amount) }
          : cardRow(r.posted_on, r.merchant, r.amount);
        return r.external_id ? { ...row, external_id: r.external_id } : row;
      });
    return group({
      key: acc.last4 || "0", format: "ofx", formatName: "OFX / QFX statement", kind, last4: acc.last4, rows,
      accountType: savings ? "savings" : "checking", skipped: auto.skipped, reasons: auto.reasons, flipped: src.flipped,
    });
  });
}

function qifGroups(text: string, opts: DetectOptions): ParsedGroup[] | string {
  const bankType = /^\s*!type:\s*(bank|cash)/im.test(text);
  const cardType = /^\s*!type:\s*(ccard|oth l)/im.test(text);
  const kind: FileKind = opts.kind ?? (cardType ? "card" : bankType ? "account" : "unknown");
  const q = parseQif(text, { sign: kind === "account" ? "keep" : "auto" });
  if (!q.ok) return q.error ?? "Could not read the QIF file.";
  const rows = q.rows.map((r): NormRow =>
    kind === "account" ? { date: r.posted_on, description: r.merchant, amount: r.amount, ...bankHints(r.merchant, r.amount) } : cardRow(r.posted_on, r.merchant, r.amount),
  );
  return [group({ format: "qif", formatName: "QIF file", kind, rows, skipped: q.skipped, reasons: q.reasons, flipped: q.flipped })];
}

// ---------------------------------------------------------------- entry point

/** Read one file. A file can hold several accounts (OFX, multi-card CSV): one group each. */
export function detectFile(fileName: string, content: string, opts: DetectOptions = {}): DetectResult {
  const text = String(content ?? "").replace(/^﻿/, "");
  if (!text.trim()) return { ok: false, error: "The file is empty." };
  if (text.length > MAX_UPLOAD_CHARS) return { ok: false, error: "The file is larger than 2 MB. Export a shorter date range." };
  if (text.startsWith("%PDF") || text.startsWith("PK\u0003\u0004") || text.slice(0, 2000).includes("\u0000")) {
    return { ok: false, error: "This is not a text file. Download CSV, OFX, QFX or QIF; for a PDF statement use “Scan a page or screenshot”." };
  }
  let groups: ParsedGroup[] | string;
  if (looksLikeOfx(text)) groups = ofxGroups(text, opts);
  else if (looksLikeQif(text)) groups = qifGroups(text, opts);
  else {
    const recs = parseCsvRecords(text);
    if (recs.length < 2) return { ok: false, error: "No rows found. Is this a transaction export?" };
    const head = recs[0].map(norm);
    const at = (n: string) => head.indexOf(n);
    const all = (...n: string[]) => n.every((x) => at(x) >= 0);
    if (!opts.mapping && all("transaction date", "post date", "description", "type", "amount")) groups = [chaseCard(recs, at)];
    else if (!opts.mapping && all("details", "posting date", "description", "amount", "type")) groups = [chaseChecking(recs, at)];
    else if (!opts.mapping && all("transaction date", "card no", "description", "debit", "credit")) groups = capitalOneCard(recs, at);
    else if (!opts.mapping && all("account number", "transaction description", "transaction date", "transaction type", "transaction amount")) groups = [capitalOneBank(recs, at)];
    else if (!opts.mapping && all("date", "transaction", "name", "memo", "amount")) groups = [usBank(recs, at, fileName, opts.kind)];
    else if (!opts.mapping && all("date", "description", "amount") && looksAmex(recs, at, fileName)) groups = [amex(recs, at)];
    else groups = genericCsv(text, fileName, opts);
  }
  if (typeof groups === "string") return { ok: false, error: groups };
  if (!groups.length) return { ok: false, error: "No rows found. Is this a transaction export?" };
  const nameL4 = last4FromName(fileName);
  const inst = institutionFrom(fileName);
  for (const g of groups) {
    if (!g.last4 && groups.length === 1) g.last4 = nameL4;
    if (!g.institution) g.institution = inst;
    if (/saving/i.test(fileName)) g.accountType = "savings";
    else if (/(^|[\s_-])CD([\s_.-]|$)/.test(fileName)) g.accountType = "cd";
    if (opts.flip) {
      g.rows = g.rows.map((r) => {
        if (g.kind === "account") return { ...r, amount: -r.amount, ...bankHints(r.description, -r.amount) };
        const x = cardRow(r.date, r.description, -r.amount);
        return r.external_id ? { ...x, external_id: r.external_id } : x;
      });
      g.flipped = !g.flipped;
    }
    if (g.rows.length > MAX_UPLOAD_ROWS) return { ok: false, error: `More than ${MAX_UPLOAD_ROWS} rows. Export a shorter date range.` };
  }
  return { ok: true, groups };
}

export function dateRange(rows: { date: string }[]): { from: string; to: string } | null {
  if (!rows.length) return null;
  let from = rows[0].date, to = rows[0].date;
  for (const r of rows) {
    if (r.date < from) from = r.date;
    if (r.date > to) to = r.date;
  }
  return { from, to };
}
