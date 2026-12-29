// What the LLM is asked to read from a card screenshot / statement, and the strict validation of its answer (docs/25).
// The model's output is untrusted text: nothing here is stored until the holder reviews it, and every field is
// re-validated by the normal wallet routes when saved. Full card numbers are never kept (only the last four).
import { CATEGORIES } from "../card-match";

export const DOC_KINDS = ["statement", "transactions", "card", "offers", "other"] as const;
export type DocKind = (typeof DOC_KINDS)[number];

export type ExtractedTxn = {
  date: string; // YYYY-MM-DD
  merchant: string;
  /** purchases and fees positive; payments, credits and refunds negative (same convention as the transactions page) */
  amount: number;
  category: string; // a CATEGORIES id or ""
  kind: "purchase" | "refund" | "payment" | "fee" | "interest" | "other";
};

export type ExtractedOffer = { title: string; merchant: string; amount: number; expires_on: string; activation_required: boolean };

export type Extraction = {
  doc_kind: DocKind;
  card: { issuer: string; name: string; last4: string };
  statement: {
    period_start: string; period_end: string; due_date: string;
    new_balance: number | null; minimum_payment: number | null; credit_limit: number | null; apr: number | null;
  };
  transactions: ExtractedTxn[];
  offers: ExtractedOffer[];
  notes: string[];
};

export const MAX_TXNS = 400;
export const MAX_OFFERS = 40;

const CATEGORY_IDS = new Set<string>(CATEGORIES.map((c) => c.id));

// ---------------------------------------------------------------------------

const PAN_RUN = /(?:\d[ -]?){12,18}\d/g;

/** Free text from the model: no control chars, no card-number-looking digit runs, bounded length. */
export function cleanField(v: unknown, max: number): string {
  let s = typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
  s = s.replace(/[\u0000-\u001f\u007f]/g, " ").replace(PAN_RUN, "[number removed]").replace(/\s+/g, " ").trim();
  return s.slice(0, max);
}

export function toIsoDate(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return "";
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return "";
  return s;
}

export function toAmount(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && Math.abs(v) < 10_000_000 ? Math.round(v * 100) / 100 : null;
  if (typeof v !== "string") return null;
  let s = v.trim();
  if (!s) return null;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s) || /\bCR\b/i.test(s);
  s = s.replace(/[^0-9.]/g, "");
  if (!s || (s.match(/\./g) ?? []).length > 1) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n >= 10_000_000) return null;
  return Math.round((neg ? -n : n) * 100) / 100;
}

/** Pull the first balanced JSON object out of a reply that may carry fences or chatter. */
export function extractJson(text: string): unknown {
  const t = text.replace(/^﻿/, "");
  const start = t.indexOf("{");
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try {
        return JSON.parse(t.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function normalizeExtraction(raw: unknown): { extraction: Extraction; warnings: string[] } {
  const r = obj(raw);
  const warnings: string[] = [];
  const kindRaw = cleanField(r.doc_kind, 20).toLowerCase();
  const doc_kind: DocKind = (DOC_KINDS as readonly string[]).includes(kindRaw) ? (kindRaw as DocKind) : "other";

  const c = obj(r.card);
  const last4Raw = cleanField(c.last4, 12).replace(/\D/g, "");
  const card = { issuer: cleanField(c.issuer, 60), name: cleanField(c.name, 80), last4: last4Raw.length >= 4 ? last4Raw.slice(-4) : "" };

  const s = obj(r.statement);
  const apr = toAmount(s.apr);
  const statement = {
    period_start: toIsoDate(s.period_start), period_end: toIsoDate(s.period_end), due_date: toIsoDate(s.due_date),
    new_balance: toAmount(s.new_balance), minimum_payment: toAmount(s.minimum_payment), credit_limit: toAmount(s.credit_limit),
    apr: apr !== null && apr >= 0 && apr <= 100 ? apr : null,
  };

  const txns: ExtractedTxn[] = [];
  let dropped = 0;
  const rawTx = Array.isArray(r.transactions) ? r.transactions : [];
  for (const t of rawTx.slice(0, MAX_TXNS * 2)) {
    const o = obj(t);
    const date = toIsoDate(o.date);
    const amount = toAmount(o.amount);
    const merchant = cleanField(o.merchant, 120);
    if (!date || amount === null || amount === 0 || !merchant) {
      dropped++;
      continue;
    }
    const cat = cleanField(o.category, 20).toLowerCase();
    const k = cleanField(o.kind, 12).toLowerCase();
    const kind = (["purchase", "refund", "payment", "fee", "interest", "other"] as const).find((x) => x === k) ?? (amount < 0 ? "refund" : "purchase");
    // keep the sign convention honest: a "payment"/"refund" is never positive, a "purchase"/"fee" never negative
    const fixed = (kind === "payment" || kind === "refund") && amount > 0 ? -amount : (kind === "purchase" || kind === "fee" || kind === "interest") && amount < 0 ? -amount : amount;
    txns.push({ date, merchant, amount: fixed, category: CATEGORY_IDS.has(cat) ? cat : "", kind });
    if (txns.length >= MAX_TXNS) break;
  }
  if (dropped) warnings.push(`${dropped} row${dropped === 1 ? "" : "s"} without a valid date, merchant or amount were skipped.`);
  if (rawTx.length > MAX_TXNS) warnings.push(`Only the first ${MAX_TXNS} transactions were kept. Upload fewer pages at a time.`);

  const offers: ExtractedOffer[] = [];
  for (const x of (Array.isArray(r.offers) ? r.offers : []).slice(0, MAX_OFFERS)) {
    const o = obj(x);
    const title = cleanField(o.title, 120);
    if (!title) continue;
    offers.push({
      title, merchant: cleanField(o.merchant, 80), amount: Math.max(0, toAmount(o.amount) ?? 0),
      expires_on: toIsoDate(o.expires_on), activation_required: o.activation_required === true,
    });
  }

  const notes = (Array.isArray(r.notes) ? r.notes : []).map((n) => cleanField(n, 200)).filter(Boolean).slice(0, 8);
  return { extraction: { doc_kind, card, statement, transactions: txns, offers, notes }, warnings };
}
