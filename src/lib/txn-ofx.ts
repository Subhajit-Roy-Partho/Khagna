// OFX / QFX parser (SGML 1.x and XML 2.x). Pure and client-safe: runs in the browser, only the normalised
// rows leave the device. Linear-time tokenizer (indexOf scanning, no backtracking regexes, no eval, no DOM
// parser), file size capped, credentials blocks are skipped before anything is kept, and only the last four
// digits of an account number are ever retained.
import { MAX_FILE_BYTES, isValidDate, last4Digits, type ImportRow, type RowIssue } from "./txn-types";

export type SignMode = "auto" | "flip" | "keep";
export type OfxAccount = { last4: string; kind: "credit" | "bank" | "unknown"; rows: number };
export type OfxResult = {
  ok: boolean;
  error?: string;
  rows: ImportRow[];
  /** statement lines that could not be used (bad date, amount or no description) */
  skipped: number;
  reasons: string[];
  /** one per skipped transaction ("transaction N" = its position among the STMTTRN blocks) */
  issues: RowIssue[];
  accounts: OfxAccount[];
  /** true when TRNAMT signs were negated (OFX lists money out as negative; Khagna wants purchases positive) */
  flipped: boolean;
  /** how many credentials blocks / leaf tags were dropped unread */
  strippedCredentials: number;
  truncated: boolean;
};

export const MAX_OFX_ROWS = 50_000;
const MAX_VALUE = 1000;

// blocks that may hold credentials or session secrets: skipped entirely, never read
const SKIP_BLOCKS = new Set(["SIGNONMSGSRQV1", "SIGNONMSGSRSV1", "SONRQ", "SONRS", "PINCHRQ", "ACCTINFOTRNRQ"]);
// leaf tags that are credentials wherever they appear: counted and dropped
const SECRET_LEAVES = new Set(["USERID", "USERPASS", "USERKEY", "ACCESSKEY", "AUTHTOKEN", "SESSCOOKIE", "PIN", "NEWUSERPASS", "TAN"]);
const SPEND_TYPES = new Set(["DEBIT", "POS", "ATM", "CHECK", "FEE", "SRVCHG", "DIRECTDEBIT"]);

type Tok = { name: string; close: boolean; value: string };

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decodeEntities(s: string): string {
  if (s.indexOf("&") < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|[a-zA-Z]{2,6});/g, (m, e: string) => {
    if (e[0] === "#") {
      const cp = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : "";
    }
    return ENTITY[e.toLowerCase()] ?? m;
  });
}

/** Linear tokenizer. Every indexOf result is cached so hostile input cannot cause quadratic rescans. */
function* tokenize(src: string, start: number): Generator<Tok> {
  const n = src.length;
  let i = start;
  let gt = -2; // cached position of the next '>' at or after the last query; -1 = none left
  while (i < n) {
    const lt = src.indexOf("<", i);
    if (lt < 0) return;
    if (src.startsWith("<!--", lt)) { const e = src.indexOf("-->", lt + 4); if (e < 0) return; i = e + 3; continue; }
    if (src.startsWith("<![CDATA[", lt)) { const e = src.indexOf("]]>", lt + 9); if (e < 0) return; i = e + 3; continue; }
    if (gt !== -1 && gt < lt + 1) gt = src.indexOf(">", lt + 1);
    if (gt < 0) return;
    if (src[lt + 1] === "?" || src[lt + 1] === "!") { i = gt + 1; continue; }
    if (gt - lt > 120) { i = lt + 1; continue; } // not a tag
    const inner = src.slice(lt + 1, gt);
    const close = inner.charCodeAt(0) === 47; // '/'
    let name = close ? inner.slice(1) : inner;
    const sp = name.search(/[\s/]/);
    if (sp >= 0) name = name.slice(0, sp);
    name = name.toUpperCase();
    // value: text up to the next '<', with CDATA sections folded in
    let pos = gt + 1;
    let value = "";
    for (;;) {
      const nx = src.indexOf("<", pos);
      const end = nx < 0 ? n : nx;
      if (value.length < MAX_VALUE) value += src.slice(pos, Math.min(end, pos + MAX_VALUE));
      if (nx >= 0 && src.startsWith("<![CDATA[", nx)) {
        const ce = src.indexOf("]]>", nx + 9);
        if (ce < 0) { pos = n; break; }
        if (value.length < MAX_VALUE) value += src.slice(nx + 9, Math.min(ce, nx + 9 + MAX_VALUE));
        pos = ce + 3;
        continue;
      }
      pos = end;
      break;
    }
    if (name) yield { name, close, value: close ? "" : decodeEntities(value).replace(/\s+/g, " ").trim().slice(0, MAX_VALUE) };
    i = pos;
  }
}

/** OFX date YYYYMMDD[HHMMSS[.XXX]][[offset:TZ]] -> YYYY-MM-DD (the calendar date as stated by the bank). "" when invalid. */
export function parseOfxDate(raw: string): string {
  const s = String(raw ?? "").trim();
  if (s.length < 8 || s.length > 40 || !/^\d{8}/.test(s)) return "";
  if (s.length > 8 && !/^\d{8}(?:\d{2}(?:\d{2}(?:\d{2})?)?)?(?:\.\d{1,6})?(?:\[[^\]]{0,20}\])?$/.test(s)) return "";
  const d = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return isValidDate(d) ? d : "";
}

/** OFX amount: '.' or ',' decimal separator; thousands separators tolerated when both appear. NaN when invalid. */
export function parseOfxAmount(raw: string): number {
  let s = String(raw ?? "").trim();
  if (!s || s.length > 30) return NaN;
  let neg = false;
  if (s[0] === "-") { neg = true; s = s.slice(1); } else if (s[0] === "+") s = s.slice(1);
  s = s.replace(/^\$/, "");
  const dot = s.lastIndexOf("."), comma = s.lastIndexOf(",");
  if (dot >= 0 && comma >= 0) {
    if (comma < dot) s = s.replace(/,/g, "");
    else s = s.replace(/\./g, "").replace(",", ".");
  } else if (comma >= 0) {
    if (s.indexOf(",") !== comma) s = s.replace(/,/g, ""); // several commas = thousands separators
    else s = s.replace(",", ".");
  }
  if (!/^\d{1,15}(?:\.\d{1,8})?$/.test(s) && !/^\.\d{1,8}$/.test(s)) return NaN;
  const v = parseFloat(s);
  return neg ? -v : v;
}

export function looksLikeOfx(text: string): boolean {
  const head = String(text ?? "").slice(0, 4000).toUpperCase();
  return head.includes("OFXHEADER") || head.includes("<OFX>") || head.includes("<OFX ");
}

type RawTxn = { type: string; date: string; amt: string; fitid: string; name: string; memo: string; acct: string; kind: OfxAccount["kind"] };

export function parseOfx(text: string, opts: { sign?: SignMode } = {}): OfxResult {
  const empty: OfxResult = { ok: false, rows: [], skipped: 0, reasons: [], issues: [], accounts: [], flipped: false, strippedCredentials: 0, truncated: false };
  const src = String(text ?? "");
  if (src.length > MAX_FILE_BYTES) return { ...empty, error: "File is larger than 5 MB." };
  const m = /<OFX[\s>]/i.exec(src);
  if (!m) return { ...empty, error: "This does not look like an OFX/QFX file (no <OFX> element)." };

  const raws: RawTxn[] = [];
  let strippedCredentials = 0;
  let skipUntil = "";
  let skipDepth = 0;
  let acct = "";
  let kind: OfxAccount["kind"] = "unknown";
  let inAcctFrom = false;
  let cur: Partial<RawTxn> | null = null;
  let truncated = false;
  const flush = () => {
    if (!cur) return;
    if (raws.length >= MAX_OFX_ROWS) truncated = true;
    else raws.push({ type: cur.type ?? "", date: cur.date ?? "", amt: cur.amt ?? "", fitid: cur.fitid ?? "", name: cur.name ?? "", memo: cur.memo ?? "", acct, kind });
    cur = null;
  };

  for (const t of tokenize(src, m.index)) {
    if (skipUntil) {
      // skip a whole credentials block (same-name nesting is counted)
      if (t.name === skipUntil) skipDepth += t.close ? -1 : 1;
      if (skipDepth <= 0) skipUntil = "";
      continue;
    }
    if (!t.close && SKIP_BLOCKS.has(t.name)) { skipUntil = t.name; skipDepth = 1; strippedCredentials++; continue; }
    if (!t.close && SECRET_LEAVES.has(t.name)) { strippedCredentials++; continue; }
    if (t.close) {
      if (t.name === "STMTTRN") flush();
      else if (t.name === "BANKACCTFROM" || t.name === "CCACCTFROM") inAcctFrom = false;
      continue;
    }
    switch (t.name) {
      case "STMTTRN": flush(); cur = {}; break;
      case "CCSTMTRS": case "CCSTMTTRNRS": flush(); acct = ""; kind = "credit"; break;
      case "STMTRS": case "STMTTRNRS": flush(); acct = ""; kind = "bank"; break;
      case "INVSTMTRS": case "INVSTMTTRNRS": flush(); acct = ""; kind = "unknown"; break;
      case "BANKACCTFROM": case "CCACCTFROM": inAcctFrom = true; break;
      case "ACCTID": if (inAcctFrom) acct = last4Digits(t.value); break; // only the last four digits are ever kept
      default:
        if (cur) {
          if (t.name === "TRNTYPE") cur.type = t.value.toUpperCase();
          else if (t.name === "DTPOSTED") cur.date = t.value;
          else if (t.name === "DTUSER" && !cur.date) cur.date = t.value;
          else if (t.name === "TRNAMT") cur.amt = t.value;
          else if (t.name === "FITID") cur.fitid = t.value;
          else if (t.name === "NAME" && !cur.name) cur.name = t.value;
          else if (t.name === "MEMO" && !cur.memo) cur.memo = t.value;
        }
    }
  }
  flush();

  // sign convention: OFX lists money OUT as negative. Some exporters do the opposite; detect it from the TRNTYPE of
  // debit-like lines (majority positive => the file already has purchases positive).
  const mode = opts.sign ?? "auto";
  let flip = true;
  if (mode === "keep") flip = false;
  else if (mode === "auto") {
    let pos = 0, neg = 0;
    for (const r of raws) {
      if (!SPEND_TYPES.has(r.type)) continue;
      const a = parseOfxAmount(r.amt);
      if (a > 0) pos++; else if (a < 0) neg++;
    }
    if (pos > neg) flip = false;
  }

  const rows: ImportRow[] = [];
  const reasons: string[] = [];
  const byAcct = new Map<string, OfxAccount>();
  let skipped = 0;
  const issues: RowIssue[] = [];
  const bad = (why: string, n: number, detail: string) => {
    skipped++;
    if (reasons.length < 5 && !reasons.includes(why)) reasons.push(why);
    if (issues.length < 500) issues.push({ at: `transaction ${n + 1}`, reason: detail });
  };
  for (const [n, r] of raws.entries()) {
    const posted_on = parseOfxDate(r.date);
    if (!posted_on) { bad("bad date", n, r.date ? `date "${r.date.slice(0, 40)}" is not a recognised date` : "date is missing"); continue; }
    const a = parseOfxAmount(r.amt);
    if (!Number.isFinite(a) || Math.abs(a) >= 10_000_000) { bad("bad amount", n, r.amt ? `amount "${r.amt.slice(0, 40)}" is not a number` : "amount is missing"); continue; }
    const amount = Math.round((flip ? -a : a) * 100) / 100 + 0; // + 0 turns -0 into 0
    if (amount === 0) { bad("zero amount", n, "amount is zero"); continue; }
    const merchant = (r.name || r.memo).replace(/\s+/g, " ").trim().slice(0, 200);
    if (!merchant) { bad("no description", n, "name and memo are empty"); continue; }
    const row: ImportRow = { posted_on, merchant, amount };
    if (r.name && r.memo && r.memo !== r.name) row.note = r.memo.slice(0, 200);
    if (r.fitid) row.external_id = r.fitid.slice(0, 100);
    if (r.acct) row.card = r.acct;
    rows.push(row);
    const key = `${r.acct}|${r.kind}`;
    const acc = byAcct.get(key) ?? { last4: r.acct, kind: r.kind, rows: 0 };
    acc.rows++;
    byAcct.set(key, acc);
  }
  if (!rows.length) return { ...empty, error: raws.length ? `No usable transactions (${skipped} skipped: ${reasons.join(", ")}).` : "No transactions (STMTTRN) found in the file.", skipped, reasons, issues, strippedCredentials };
  return { ok: true, rows, skipped, reasons, issues, accounts: [...byAcct.values()], flipped: flip, strippedCredentials, truncated };
}
