// Wallet import / export file: parse -> plan (preview, never writes) -> apply (one all-or-nothing batch).
//
// Everything is scoped to the caller's lower-cased email. The file format is documented in
// docs/15-wallet-import-format.md. Field rules are NOT re-implemented here: the validators of
// wallet-validate.ts (parseUserCardFields, parseBenefit, parseOffer, last4, noCardNumber) decide,
// so an imported card/offer obeys exactly the same rules as one added through the normal API.
import { dump, JSON_SCHEMA, load } from "js-yaml";
import type { InStatement } from "@libsql/client";
import { getDb, initDb } from "./db";
import { choiceToBenefits, getCardOptions, type ChoiceSlot } from "./card-options";
import { listWalletCards } from "./wallet-server";
import { withBonusDeadlineDefault } from "./signup-bonus";
import type { UserCard } from "./wallet-types";
import {
  ValidationError, assertCardDates, dateStr, nullableNum, noCardNumber, parseBenefit, parseOffer, parseUserCardFields, requiredStr, str,
  type BenefitInput,
} from "./wallet-validate";

// ------------------------------------------------------------------ limits
export const MAX_FILE_BYTES = 512 * 1024;
export const MAX_CARDS = 100; // per file AND per wallet (existing + new)
export const MAX_OFFERS_PER_CARD = 200;
export const MAX_BENEFITS_PER_CARD = 50;
const MAX_DEPTH = 12;
export const FORMAT_VERSION = 1;

export type OnConflict = "skip" | "merge" | "replace";
export const ON_CONFLICT_VALUES: readonly OnConflict[] = ["skip", "merge", "replace"];
export type ImportAction = "create" | "update" | "skip" | "error";

type Obj = Record<string, unknown>;
const has = (o: Obj, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v: unknown): v is Obj => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

// ------------------------------------------------------------------ parsing
export type ParsedWallet = {
  ok: true;
  format: "yaml" | "json";
  /** top-level `cards` entries (plain objects, validated only structurally) */
  cards: unknown[];
  warnings: string[];
};
export type ParseFailure = { ok: false; error: string };

function firstLine(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.split("\n")[0].slice(0, 200);
}

/** Bracket nesting depth of a JSON text (strings skipped), so JSON.parse never sees a stack bomb. */
function jsonDepthOk(text: string): boolean {
  let depth = 0;
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (inStr) {
      if (c === 92) i++;
      else if (c === 34) inStr = false;
    } else if (c === 34) inStr = true;
    else if (c === 123 || c === 91) {
      if (++depth > MAX_DEPTH) return false;
    } else if (c === 125 || c === 93) depth--;
  }
  return true;
}

function parseText(text: string, format: "yaml" | "json" | "auto"): { value: unknown; format: "yaml" | "json" } | { error: string } {
  const t = text.replace(/^﻿/, "");
  const looksJson = /^\s*[[{]/.test(t);
  const asYaml = (): { value: unknown; format: "yaml" } | { error: string } => {
    try {
      // JSON_SCHEMA: only strings, numbers, booleans, null, maps, lists. No timestamps, binary,
      // merge keys or custom tags; unquoted 0123 stays the string "0123" (last4 keeps leading zeros).
      // maxAliases:0 rejects anchors/aliases (YAML bombs); duplicate keys and multi-document input throw.
      return { value: load(t, { schema: JSON_SCHEMA, maxAliases: 0, maxDepth: MAX_DEPTH }), format: "yaml" };
    } catch (e) {
      return { error: `Could not read the file as YAML: ${firstLine(e)}` };
    }
  };
  const asJson = (): { value: unknown; format: "json" } | { error: string } => {
    if (!jsonDepthOk(t)) return { error: `The file is nested deeper than ${MAX_DEPTH} levels.` };
    try {
      return { value: JSON.parse(t), format: "json" };
    } catch (e) {
      return { error: `Could not read the file as JSON: ${firstLine(e)}` };
    }
  };
  if (format === "json") return asJson();
  if (format === "yaml") return asYaml();
  if (looksJson) {
    const j = asJson();
    if (!("error" in j)) return j;
    const y = asYaml(); // YAML flow style also starts with { or [
    return "error" in y ? j : y;
  }
  return asYaml();
}

/** Check that every nested value is plain data (objects/arrays/scalars), within depth and size limits. */
function checkPlain(v: unknown, depth: number, path: string): string | null {
  if (v === null || typeof v === "string" || typeof v === "boolean") return null;
  if (typeof v === "number") return Number.isFinite(v) ? null : `${path}: numbers must be finite.`;
  if (depth > MAX_DEPTH) return `${path}: nested too deeply.`;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const r = checkPlain(v[i], depth + 1, `${path}[${i}]`);
      if (r) return r;
    }
    return null;
  }
  if (isObj(v)) {
    for (const k of Object.keys(v)) {
      const r = checkPlain(v[k], depth + 1, `${path}.${k}`);
      if (r) return r;
    }
    return null;
  }
  return `${path}: only plain text, numbers, true/false, lists and maps are allowed.`;
}

export function parseWalletFile(text: string, format: "yaml" | "json" | "auto" = "auto"): ParsedWallet | ParseFailure {
  if (typeof text !== "string" || !text.trim()) return { ok: false, error: "The file is empty." };
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) {
    return { ok: false, error: `The file is larger than ${MAX_FILE_BYTES / 1024} KB. Split it into several files.` };
  }
  const parsed = parseText(text, format);
  if ("error" in parsed) return { ok: false, error: parsed.error };
  const root = parsed.value;
  const bad = checkPlain(root, 0, "file");
  if (bad) return { ok: false, error: bad };

  const warnings: string[] = [];
  let cards: unknown;
  if (Array.isArray(root)) {
    cards = root;
    warnings.push("The file is a bare list; add `khagna_wallet: 1` and a `cards:` key (see the template).");
  } else if (isObj(root)) {
    if (!has(root, "khagna_wallet")) {
      return { ok: false, error: "Missing `khagna_wallet: 1` at the top of the file. Download the template to see the format." };
    }
    const v = Number(root.khagna_wallet);
    if (v !== FORMAT_VERSION) return { ok: false, error: `Unsupported format version "${String(root.khagna_wallet)}". This site reads khagna_wallet: ${FORMAT_VERSION}.` };
    for (const k of Object.keys(root)) {
      if (SENSITIVE_KEY.test(normKey(k))) return { ok: false, error: `Top-level field "${k}" is never accepted. Remove it from the file.` };
      if (!TOP_KEYS.has(k)) warnings.push(`Top-level field "${k}" is not used and was ignored.`);
    }
    cards = root.cards;
  } else {
    return { ok: false, error: "The file must be a map with `khagna_wallet` and `cards`." };
  }
  if (!Array.isArray(cards)) return { ok: false, error: "`cards` must be a list of cards." };
  if (cards.length === 0) return { ok: false, error: "`cards` is empty: nothing to import." };
  if (cards.length > MAX_CARDS) return { ok: false, error: `A file can hold at most ${MAX_CARDS} cards (it has ${cards.length}).` };
  return { ok: true, format: parsed.format, cards, warnings };
}

// ------------------------------------------------------------------ field vocabulary
const TOP_KEYS = new Set(["khagna_wallet", "cards", "exported_at", "generated_by", "generated_at", "note", "notes", "source", "description"]);
const CARD_KEYS = new Set([
  "card", "custom", "holder_type", "primary_holder", "nickname", "last4", "annual_fee_override", "fee_month", "opened_on", "credit_limit",
  "statement_day", "due_day", "balance", "balance_as_of", "status", "notes", "choices", "benefits", "offers", "signup_bonus",
  "card_kind", "is_business", "virtual_card", "mobile_wallets", "apr", "promo_apr", "promo_apr_ends", "autopay", "foreign_fee_pct", "closed_on", "annual_fee_day",
]);
const CARD_SCALARS = ["holder_type", "primary_holder", "nickname", "last4", "annual_fee_override", "fee_month", "opened_on", "credit_limit", "statement_day", "due_day", "balance", "balance_as_of", "status", "notes",
  "card_kind", "is_business", "virtual_card", "mobile_wallets", "apr", "promo_apr", "promo_apr_ends", "autopay", "foreign_fee_pct", "closed_on", "annual_fee_day"];
const REF_KEYS = new Set(["bank", "name"]);
const CUSTOM_KEYS = new Set(["name", "bank", "annual_fee", "benefits"]);
const OFFER_KEYS = new Set(["title", "kind", "amount", "cadence", "expires_on", "merchant", "activation_required", "activated", "activated_on", "used", "used_on", "notes", "share", "source"]);
const BENEFIT_KEYS = new Set(["category", "place", "merchant_place", "rate", "reward_rate", "reward_type", "cap", "description", "valid_to"]);

/** Field names that must never appear in a file (credentials, full numbers, identity numbers). */
const SENSITIVE_KEY = /^(cvv2?|cvc2?|cid|csc|cvn|pin|pin_?code|password|passwd|passcode|pass|ssn|social_?security(_?number)?|tax_?id|card_?number|full_?(card_?)?number|number|pan|account_?(number|no|num)|acct(_?(number|no))?|routing(_?number)?|iban|swift|username|user_?name|login|security_?(code|answer|question)|expir(y|ation)(_?(date|month|year))?|exp(_?date)?|token|secret|otp|api_?key|auth_?code)$/;
const normKey = (k: string) => k.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** Any string anywhere under `v` that looks like a full card number. */
function panLeaf(v: unknown, path: string): string | null {
  if (typeof v === "string") {
    try {
      noCardNumber(v, "x");
      return null;
    } catch {
      return path;
    }
  }
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const r = panLeaf(v[i], `${path}[${i}]`);
      if (r) return r;
    }
  } else if (isObj(v)) {
    for (const k of Object.keys(v)) {
      const r = panLeaf(v[k], `${path}.${k}`);
      if (r) return r;
    }
  }
  return null;
}

type Msgs = { errors: string[]; warnings: string[] };

/** Unknown/sensitive keys of one object. Sensitive keys are errors, other unknown keys warnings. */
function checkKeys(o: Obj, allowed: Set<string>, path: string, m: Msgs): void {
  for (const k of Object.keys(o)) {
    if (SENSITIVE_KEY.test(normKey(k))) m.errors.push(`${path}.${k}: this field is never accepted (no card numbers, CVV, passwords, SSN or account numbers). Remove it from the file.`);
    else if (!allowed.has(k)) m.warnings.push(`${path}.${k}: unknown field ignored.`);
  }
}

// ------------------------------------------------------------------ value normalisation
/** null counts as "not given" everywhere in the file. */
function compact(o: Obj, allowed: Set<string>): Obj {
  const out: Obj = {};
  for (const k of Object.keys(o)) if (allowed.has(k) && o[k] !== null && o[k] !== undefined) out[k] = o[k];
  return out;
}

const enumNorm = (v: unknown) => String(v ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
function cleanNum(v: unknown): unknown {
  if (typeof v !== "string") return v;
  const s = v.trim();
  return /^[$\s]*-?[\d,]*\.?\d+\s*%?$/.test(s) ? s.replace(/[$,%\s]/g, "") : v;
}
const isScalar = (v: unknown) => typeof v === "string" || typeof v === "number" || typeof v === "boolean";

/** Strict ISO date: validators accept 2025-02-30 (Date rolls over); the import does not. */
function strictDate(v: unknown, label: string): string {
  const s = dateStr(v, label);
  if (s && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) !== s) throw new ValidationError(`${label} is not a real calendar date.`);
  return s;
}

function toFlag(v: unknown, label: string): 0 | 1 {
  if (v === true || v === 1) return 1;
  if (v === false || v === 0) return 0;
  const s = enumNorm(v);
  if (["true", "yes", "y", "1", "on"].includes(s)) return 1;
  if (["false", "no", "n", "0", "off", ""].includes(s)) return 0;
  throw new ValidationError(`${label} must be true or false.`);
}

const CATEGORY_ALIAS: Record<string, string> = {
  groceries: "grocery", supermarket: "grocery", supermarkets: "grocery", restaurant: "dining", restaurants: "dining", food: "dining",
  gas: "fuel", gas_stations: "fuel", gas_station: "fuel", ev: "fuel", flights: "travel", hotels: "travel", airfare: "travel",
  drugstore: "pharmacy", drugstores: "pharmacy", streaming: "entertainment", rideshare: "transit", amazon: "online", online_shopping: "online",
};
const CADENCE_ALIAS: Record<string, string> = {
  yearly: "annual", annually: "annual", year: "annual", semi_annual: "semiannual", semiannually: "semiannual", biannual: "semiannual",
  "one_time": "once", onetime: "once", single: "once", quarter: "quarterly", month: "monthly",
};
/** Friendly offer kinds map onto OFFER_KINDS (credit | offer | perk). */
const KIND_ALIAS: Record<string, { kind: string; unit?: string }> = {
  statement_credit: { kind: "credit" }, credits: { kind: "credit" },
  percent: { kind: "offer", unit: "percent" }, percentage: { kind: "offer", unit: "percent" }, cashback: { kind: "offer", unit: "percent" },
  points: { kind: "offer", unit: "points" }, miles: { kind: "offer", unit: "miles" }, discount: { kind: "offer" }, bonus: { kind: "offer" },
  benefit: { kind: "perk" },
};

// ------------------------------------------------------------------ catalog matching
export type CatalogCard = { id: number; name: string; bank: string; signup_days?: number | null };
export type Candidate = { id: number; bank: string; name: string };

const BANK_GROUPS: string[][] = [
  ["chase", "jpmorgan chase", "jp morgan chase", "jpmorgan chase bank", "jp morgan chase bank", "chase bank", "jpmorgan", "jp morgan", "jpmcb", "chase card services"],
  ["american express", "amex", "american express national bank", "americanexpress", "am ex"],
  ["capital one", "capitalone", "capital one bank", "capital one financial", "capital one n a", "cap one"],
  ["citi", "citibank", "citigroup", "citi bank", "citi cards", "citibank n a"],
  ["discover", "discover bank", "discover financial", "discover financial services"],
  ["bank of america", "bofa", "boa", "bankofamerica", "bank of america n a"],
  ["wells fargo", "wells fargo bank", "wellsfargo", "wf", "wells fargo bank n a"],
  ["us bank", "usbank", "us bancorp", "u s bank", "us bank n a"],
  ["barclays", "barclays bank", "barclays us", "barclaycard"],
  ["synchrony", "synchrony bank", "synchrony financial"],
  ["elan", "elan financial services"],
  ["bilt", "bilt rewards"],
];

/** lower-case word list: punctuation, (R)(TM)(SM), diacritics removed; "U.S." -> "us"; "+" -> "plus". */
export function words(s: string): string[] {
  const t = String(s ?? "")
    .replace(/[®™℠©]/g, "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\b(?:[a-z]\.){2,}/g, (m) => m.replace(/\./g, ""))
    .replace(/&/g, " and ")
    .replace(/\+/g, " plus ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return t ? t.split(" ") : [];
}
const squash = (s: string) => words(s).join("");

/** All spellings (as word strings) under which a catalog bank may be written. */
function bankPhrases(bank: string): Set<string> {
  const base = new Set<string>();
  const add = (s: string) => {
    const w = words(s).join(" ");
    if (w) base.add(w);
  };
  add(bank);
  add(bank.replace(/\([^)]*\)/g, " "));
  for (const m of bank.matchAll(/\(([^)]*)\)/g)) add(m[1]);
  const out = new Set(base);
  for (const g of BANK_GROUPS) {
    if ([...base].some((p) => g.some((x) => squash(x) === squash(p)))) g.forEach((x) => out.add(words(x).join(" ")));
  }
  // "Chase Bank" == "Chase": also try without a trailing "bank"/"financial"/"na"
  for (const p of [...out]) {
    const w = p.split(" ");
    while (w.length > 1 && ["bank", "na", "n", "a", "financial", "services", "usa", "inc"].includes(w[w.length - 1])) {
      w.pop();
      out.add(w.join(" "));
    }
  }
  return out;
}

// "elite" is NOT generic on its own (Citi Strata Elite is a different card); only the network tier "World Elite" is.
const GENERIC = new Set(["card", "cards", "credit", "visa", "signature", "mastercard", "master", "world", "infinite", "the", "from", "by", "and"]);

function stripPhrases(w: string[], phrases: string[][]): string[] {
  let cur = w;
  for (const p of phrases) {
    if (!p.length) continue;
    const next: string[] = [];
    for (let i = 0; i < cur.length; ) {
      if (p.every((x, j) => cur[i + j] === x)) i += p.length;
      else next.push(cur[i++]);
    }
    cur = next;
  }
  return cur;
}

/** The comparison key of a name at strictness level 0..3 (higher = more words ignored). */
function nameKey(name: string, phrases: string[][], level: number): string {
  let w = stripPhrases(words(name), phrases);
  if (level >= 1) {
    w = w.filter((x, i) => !(x === "world" && w[i + 1] === "elite") && !(x === "elite" && w[i - 1] === "world"));
    w = w.filter((x) => !GENERIC.has(x));
  }
  if (level >= 2) w = w.filter((x) => x !== "rewards");
  if (level >= 3) w = w.filter((x) => !["cash", "cashback", "back"].includes(x));
  return [...new Set(w)].sort().join(" ");
}
const nameVariants = (name: string) => {
  const noParen = name.replace(/\([^)]*\)/g, " ");
  return noParen.trim() && noParen !== name ? [name, noParen] : [name];
};

export type CatalogMatch =
  | { ok: true; card: CatalogCard; via: string }
  | { ok: false; reason: "ambiguous" | "not_found" | "unknown_bank" | "empty"; candidates: Candidate[]; message: string };

/** Tolerant but conservative: exact on normalised words at four strictness levels, never a fuzzy guess. */
export function matchCatalogCard(bank: string, name: string, catalog: CatalogCard[]): CatalogMatch {
  const asCand = (c: CatalogCard): Candidate => ({ id: c.id, bank: c.bank, name: c.name });
  const label = `${bank ? bank + " " : ""}${name}`.trim();
  if (!words(name).length) return { ok: false, reason: "empty", candidates: [], message: "card.name is required." };

  const wantBank = bank.trim() ? squash(bank) : "";
  let pool = catalog;
  if (wantBank) {
    pool = catalog.filter((c) => {
      const ph = bankPhrases(c.bank);
      return [...ph].some((p) => squash(p) === wantBank) || [...bankPhrases(bank)].some((p) => [...ph].some((q) => squash(q) === squash(p)));
    });
    if (!pool.length) {
      return { ok: false, reason: "unknown_bank", candidates: [], message: `Bank "${bank}" has no cards in the catalog. Use \`custom:\` to add "${label}" as a custom card.` };
    }
  }
  const phrasesOf = (c: CatalogCard) => [...bankPhrases(c.bank)].map((p) => p.split(" ")).sort((a, b) => b.length - a.length);
  for (let level = 0; level <= 3; level++) {
    const hits = pool.filter((c) => {
      const ph = phrasesOf(c);
      const want = nameKey(name, ph, level);
      return want !== "" && nameVariants(c.name).some((v) => nameKey(v, ph, level) === want);
    });
    if (hits.length === 1) return { ok: true, card: hits[0], via: level === 0 ? "exact" : `normalised (level ${level})` };
    if (hits.length > 1) {
      return {
        ok: false, reason: "ambiguous", candidates: hits.map(asCand),
        message: `"${label}" is ambiguous: it fits ${hits.map((h) => `${h.bank} ${h.name}`).join("; ")}. Give the exact bank and card name.`,
      };
    }
  }
  const wantW = new Set(nameKey(name, [], 3).split(" "));
  const scored = pool
    .map((c) => ({ c, s: nameKey(c.name, [], 3).split(" ").filter((x) => wantW.has(x)).length }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 5)
    .map((x) => asCand(x.c));
  return {
    ok: false, reason: "not_found", candidates: scored,
    message: `"${label}" is not in the catalog.${scored.length ? ` Closest: ${scored.map((c) => `${c.bank} ${c.name}`).join("; ")}.` : ""} Use the exact catalog name, or \`custom:\` to add it as a custom card.`,
  };
}

// ------------------------------------------------------------------ plan types
export type ImportCounts = Record<"cards" | "offers" | "benefits" | "choices", Record<ImportAction, number>>;

type ItemBase = { action: ImportAction; messages: string[] };
export type OfferPlan = ItemBase & {
  index: number; title: string; merchant: string; expires_on: string; amount: number; kind: string; share: number;
  existing_id: number | null; changed: string[]; fields: Record<string, string | number>;
};
export type BenefitPlan = ItemBase & {
  index: number; description: string; category: string; place: string; rate: number;
  existing_id: number | null; changed: string[]; fields: BenefitInput | null;
};
export type ChoicePlan = ItemBase & { slot_key: string; label: string; picks: string[]; pick_labels: string[]; valid_to: string; existing: boolean };
export type CardPlan = ItemBase & {
  index: number; label: string; kind: "catalog" | "custom";
  card_id: number | null; bank: string; name: string; match: string; candidates: Candidate[];
  existing_id: number | null; changed: string[];
  fields: Record<string, string | number | null>;
  custom: { name: string; bank: string; fee: number } | null;
  choices: ChoicePlan[]; benefits: BenefitPlan[]; offers: OfferPlan[];
  /** the sign-up bonus stated in the file (after validation), null when the file has none */
  signup_bonus: SignupBonus | null;
  delete_offer_ids: number[]; delete_benefit_ids: number[];
};
export type ImportPlan = {
  on_conflict: OnConflict;
  cards: CardPlan[];
  warnings: string[];
  counts: ImportCounts;
  has_errors: boolean;
  wallet_cards_before: number;
  wallet_cards_after: number;
};

const emptyCounts = (): ImportCounts => {
  const z = () => ({ create: 0, update: 0, skip: 0, error: 0 });
  return { cards: z(), offers: z(), benefits: z(), choices: z() };
};

// ------------------------------------------------------------------ signup_bonus
// Optional per-card object { text, reward, target_spend, deadline, spent, done } that maps onto the
// user_cards columns bonus_text, bonus_reward, bonus_target_spend, bonus_deadline, bonus_spent, bonus_done.
// The values are validated by parseUserCardFields (same rules as the normal API).
const BONUS_KEYS = new Set(["text", "reward", "target_spend", "deadline", "spent", "done", "skipped"]);
const BONUS_COLUMN: Record<string, string> = { text: "bonus_text", reward: "bonus_reward", target_spend: "bonus_target_spend", deadline: "bonus_deadline", spent: "bonus_spent", done: "bonus_done", skipped: "bonus_skipped" };
const BONUS_COLUMNS = Object.values(BONUS_COLUMN);
export type SignupBonus = { text: string; reward: string; target_spend: number | null; deadline: string; spent: number | null; done: boolean; skipped?: boolean };

/** Raw `signup_bonus` map -> bonus_* entries for parseUserCardFields. Problems go to m.errors. */
function bonusToFields(raw: unknown, path: string, m: Msgs): Obj {
  const out: Obj = {};
  if (!isObj(raw)) {
    m.errors.push(`${path}: must be a map {text, reward, target_spend, deadline, spent, done}.`);
    return out;
  }
  checkKeys(raw, BONUS_KEYS, path, m);
  const pan = panLeaf(raw, path);
  if (pan) m.errors.push(`${pan}: looks like it contains a full card number.`);
  for (const k of Object.keys(raw)) {
    if (!BONUS_KEYS.has(k) || raw[k] === null || raw[k] === undefined) continue;
    if (!isScalar(raw[k])) {
      m.errors.push(`${path}.${k}: must be a single value.`);
      continue;
    }
    out[BONUS_COLUMN[k]] = raw[k];
  }
  return out;
}

// ------------------------------------------------------------------ item parsers
const CARD_NUM_FIELDS = ["annual_fee_override", "credit_limit", "balance", "fee_month", "statement_day", "due_day", "apr", "promo_apr", "foreign_fee_pct", "annual_fee_day"];

/** Validate one offer object. Returns the full or provided-only field set; throws ValidationError. */
function parseOfferObj(raw: Obj, partial: boolean, m: Msgs, path: string): Record<string, string | number> {
  const o = compact(raw, OFFER_KEYS);
  for (const k of Object.keys(o)) if (!isScalar(o[k])) throw new ValidationError(`${k} must be a single value, not a list or map.`);
  const bad = panLeaf(o, path);
  if (bad) throw new ValidationError(`${bad.slice(path.length + 1) || "offer"} looks like it contains a full card number. Remove it.`);
  if (has(o, "amount")) o.amount = cleanNum(o.amount);
  if (has(o, "kind")) {
    const k = enumNorm(o.kind);
    const a = KIND_ALIAS[k];
    if (a) {
      o.kind = a.kind;
      m.warnings.push(`${path}.kind: "${String(raw.kind)}" is stored as "${a.kind}".`);
      if (a.unit && Number(o.amount) > 0) {
        const note = `Amount is in ${a.unit}.`;
        o.notes = has(o, "notes") ? `${String(o.notes).trim()} ${note}`.trim() : note;
      }
    } else o.kind = k;
  }
  if (has(o, "cadence")) {
    const c = enumNorm(o.cadence);
    o.cadence = CADENCE_ALIAS[c] ?? c;
  }
  if (has(o, "title")) noCardNumber(String(o.title), "Title");
  for (const f of ["activation_required", "activated", "share", "used"]) if (has(o, f)) o[f] = toFlag(o[f], f);
  if (has(o, "activated_on")) o.activated_on = strictDate(o.activated_on, "Activated on");
  const used_on = has(o, "used_on") ? strictDate(o.used_on, "Used on") : undefined;
  if (has(o, "expires_on")) o.expires_on = strictDate(o.expires_on, "Expiry");
  const f: Record<string, string | number> = parseOffer(o, partial);
  if (has(o, "source")) {
    const src = enumNorm(o.source);
    if (src === "manual" || src === "import") f.source = src;
    else if (src === "community") {
      f.source = "import";
      m.warnings.push(`${path}.source: "community" cannot be set by a file; stored as "import".`);
    } else throw new ValidationError("source must be manual or import.");
  } else if (!partial) f.source = "import";
  if (has(o, "used")) {
    f.used = Number(o.used);
    f.used_on = f.used ? used_on ?? "" : "";
  } else if (used_on !== undefined) f.used_on = used_on;
  if (partial && !has(o, "title")) delete f.title;
  if (f.activated === 1 && !f.activation_required) {
    if (!partial || has(o, "activated")) f.activation_required = 1;
  }
  return f;
}

function parseBenefitObj(raw: Obj, m: Msgs, path: string): BenefitInput {
  const o = compact(raw, BENEFIT_KEYS);
  for (const k of Object.keys(o)) if (!isScalar(o[k])) throw new ValidationError(`${k} must be a single value, not a list or map.`);
  const bad = panLeaf(o, path);
  if (bad) throw new ValidationError(`${bad.slice(path.length + 1)} looks like it contains a full card number. Remove it.`);
  const b: Obj = { ...o };
  if (has(o, "place")) b.merchant_place = enumNorm(o.place).replace(/_/g, " ");
  else if (has(o, "merchant_place")) b.merchant_place = String(o.merchant_place).trim().toLowerCase();
  if (has(o, "rate")) b.reward_rate = cleanNum(o.rate);
  else if (has(o, "reward_rate")) b.reward_rate = cleanNum(o.reward_rate);
  if (has(b, "category")) {
    const c = enumNorm(b.category);
    b.category = CATEGORY_ALIAS[c] ?? c;
    if (CATEGORY_ALIAS[c]) m.warnings.push(`${path}.category: "${String(raw.category)}" is stored as "${String(b.category)}".`);
  }
  if (has(b, "reward_type")) b.reward_type = enumNorm(b.reward_type);
  if (has(b, "valid_to")) b.valid_to = strictDate(b.valid_to, "Valid until");
  return parseBenefit(b);
}

// ------------------------------------------------------------------ DB snapshots
type WalletSnapshot = {
  cards: UserCard[];
  offers: Map<number, Array<Record<string, unknown>>>;
  benefits: Map<number, Array<Record<string, unknown>>>;
};

async function loadSnapshot(email: string): Promise<{ catalog: CatalogCard[]; wallet: WalletSnapshot }> {
  await initDb();
  const db = getDb();
  const catalog = (await db.execute("SELECT id, name, bank, signup_days FROM cards")).rows.map((r) => ({ id: Number(r.id), name: String(r.name ?? ""), bank: String(r.bank ?? ""), signup_days: r.signup_days === null || r.signup_days === undefined ? null : Number(r.signup_days) }));
  const cards: UserCard[] = await listWalletCards(email);
  const offers = new Map<number, Array<Record<string, unknown>>>();
  const benefits = new Map<number, Array<Record<string, unknown>>>();
  if (cards.length) {
    const ph = cards.map(() => "?").join(",");
    const ids = cards.map((c) => c.id);
    for (const r of (await db.execute({ sql: `SELECT o.* FROM user_card_offers o JOIN user_cards u ON u.id=o.user_card_id WHERE u.user_email=? AND o.user_card_id IN (${ph})`, args: [email, ...ids] })).rows) {
      const k = Number(r.user_card_id);
      (offers.get(k) ?? offers.set(k, []).get(k)!).push({ ...r });
    }
    for (const r of (await db.execute({ sql: `SELECT b.* FROM user_card_benefits b JOIN user_cards u ON u.id=b.user_card_id WHERE u.user_email=? AND b.user_card_id IN (${ph})`, args: [email, ...ids] })).rows) {
      const k = Number(r.user_card_id);
      (benefits.get(k) ?? benefits.set(k, []).get(k)!).push({ ...r });
    }
  }
  return { catalog, wallet: { cards, offers, benefits } };
}

const lc = (v: unknown) => String(v ?? "").trim().toLowerCase();
const offerKey = (title: unknown, merchant: unknown, expires: unknown) => `${lc(title)}|${lc(merchant)}|${String(expires ?? "").trim()}`;
function same(a: unknown, b: unknown): boolean {
  if (a === null || a === undefined || b === null || b === undefined) return (a ?? null) === (b ?? null);
  if (typeof a === "number" || typeof b === "number") return Number(a) === Number(b);
  return String(a) === String(b);
}

// ------------------------------------------------------------------ planning
type ResolvedRef =
  | { kind: "catalog"; card: CatalogCard; via: string }
  | { kind: "custom"; name: string; bank: string; fee: number | null }
  | { kind: "error"; candidates: Candidate[] };

function resolveCardRef(raw: Obj, catalog: CatalogCard[], path: string, m: Msgs): ResolvedRef {
  const hasCard = has(raw, "card") && raw.card !== null;
  const hasCustom = has(raw, "custom") && raw.custom !== null;
  if (hasCard && hasCustom) {
    m.errors.push(`${path}: give either \`card\` or \`custom\`, not both.`);
    return { kind: "error", candidates: [] };
  }
  if (!hasCard && !hasCustom) {
    m.errors.push(`${path}: each card needs \`card: {bank, name}\` (catalog) or \`custom: {name, bank, annual_fee}\`.`);
    return { kind: "error", candidates: [] };
  }
  if (hasCard) {
    let bank = "";
    let name = "";
    if (typeof raw.card === "string") name = raw.card;
    else if (isObj(raw.card)) {
      checkKeys(raw.card, REF_KEYS, `${path}.card`, m);
      if (m.errors.length) return { kind: "error", candidates: [] };
      bank = isScalar(raw.card.bank) ? String(raw.card.bank) : "";
      name = isScalar(raw.card.name) ? String(raw.card.name) : "";
    } else {
      m.errors.push(`${path}.card: must be {bank, name}.`);
      return { kind: "error", candidates: [] };
    }
    const hit = matchCatalogCard(bank.slice(0, 80), name.slice(0, 120), catalog);
    if (!hit.ok) {
      m.errors.push(`${path}.card: ${hit.message}`);
      return { kind: "error", candidates: hit.candidates };
    }
    return { kind: "catalog", card: hit.card, via: hit.via };
  }
  if (!isObj(raw.custom)) {
    m.errors.push(`${path}.custom: must be {name, bank, annual_fee}.`);
    return { kind: "error", candidates: [] };
  }
  const c = raw.custom;
  checkKeys(c, CUSTOM_KEYS, `${path}.custom`, m);
  if (m.errors.length) return { kind: "error", candidates: [] };
  try {
    const name = noCardNumber(requiredStr(c.name, "Card name", 80), "Card name");
    const bank = noCardNumber(str(c.bank, 80), "Bank");
    const fee = nullableNum(cleanNum(c.annual_fee ?? null), "Annual fee", 0, 5000);
    return { kind: "custom", name, bank, fee };
  } catch (e) {
    m.errors.push(`${path}.custom: ${(e as Error).message}`);
    return { kind: "error", candidates: [] };
  }
}

function pickExisting(ref: ResolvedRef, last4v: string, holder: string | undefined, wallet: UserCard[], m: Msgs, path: string, claimed: Set<number>): number | null | "ambiguous" {
  const cands = wallet.filter((u) =>
    ref.kind === "catalog" ? u.card_id === ref.card.id : ref.kind === "custom" ? u.card_id === null && lc(u.custom_name) === lc(ref.name) && lc(u.custom_bank) === lc(ref.bank) : false
  );
  if (!cands.length) return null;
  let hit: UserCard[] = [];
  if (last4v) {
    hit = cands.filter((u) => u.last4 === last4v);
    if (!hit.length) {
      const blank = cands.filter((u) => u.last4 === "");
      if (blank.length === 1) hit = blank;
    }
    if (!hit.length) return null;
  } else {
    hit = cands;
    if (hit.length > 1 && holder) {
      const h = hit.filter((u) => u.holder_type === holder);
      if (h.length >= 1) hit = h;
    }
  }
  if (hit.length > 1) {
    m.errors.push(`${path}: matches ${hit.length} cards already in your wallet; add \`last4\` to say which one.`);
    return "ambiguous";
  }
  if (claimed.has(hit[0].id)) {
    m.errors.push(`${path}: the same wallet card is listed twice in this file; add \`last4\` or remove the duplicate.`);
    return "ambiguous";
  }
  return hit[0].id;
}

export async function planImport(email: string, parsed: ParsedWallet, opts: { onConflict?: OnConflict } = {}): Promise<ImportPlan> {
  const onConflict: OnConflict = ON_CONFLICT_VALUES.includes(opts.onConflict as OnConflict) ? (opts.onConflict as OnConflict) : "skip";
  const { catalog, wallet } = await loadSnapshot(email);
  const today = new Date().toISOString().slice(0, 10);
  const counts = emptyCounts();
  const warnings = [...parsed.warnings];
  const cards: CardPlan[] = [];
  const claimed = new Set<number>();
  const seenNew = new Set<string>();
  let created = 0;
  const bump = (kind: keyof ImportCounts, a: ImportAction) => {
    counts[kind][a]++;
  };

  parsed.cards.forEach((entry, index) => {
    const path = `cards[${index}]`;
    const m: Msgs = { errors: [], warnings: [] };
    const plan: CardPlan = {
      action: "skip", messages: [], index, label: `Card ${index + 1}`, kind: "catalog", card_id: null, bank: "", name: "", match: "", candidates: [],
      existing_id: null, changed: [], fields: {}, custom: null, choices: [], benefits: [], offers: [], signup_bonus: null, delete_offer_ids: [], delete_benefit_ids: [],
    };
    const finish = () => {
      plan.messages = m.errors.length ? m.errors : m.warnings;
      if (m.errors.length) plan.action = "error";
      cards.push(plan);
      bump("cards", plan.action);
      for (const o of plan.offers) bump("offers", o.action);
      for (const b of plan.benefits) bump("benefits", b.action);
      for (const c of plan.choices) bump("choices", c.action);
    };

    if (!isObj(entry)) {
      m.errors.push(`${path}: must be a map with \`card\` or \`custom\`.`);
      return finish();
    }
    checkKeys(entry, CARD_KEYS, path, m);
    const ref = resolveCardRef(entry, catalog, path, m);
    if (ref.kind === "error") plan.candidates = ref.candidates;
    if (ref.kind === "catalog") {
      plan.card_id = ref.card.id; plan.bank = ref.card.bank; plan.name = ref.card.name; plan.match = ref.via;
      plan.label = `${ref.card.bank} ${ref.card.name}`;
    } else if (ref.kind === "custom") {
      plan.kind = "custom"; plan.bank = ref.bank; plan.name = ref.name; plan.custom = { name: ref.name, bank: ref.bank, fee: ref.fee ?? 0 };
      plan.label = `${ref.bank ? ref.bank + " " : ""}${ref.name}`;
    }
    // card-level scalar fields
    if (Array.isArray(entry.mobile_wallets)) entry.mobile_wallets = entry.mobile_wallets.map((x) => String(x)).join(",");
    const rawFields: Obj = {};
    for (const k of CARD_SCALARS) {
      if (has(entry, k) && entry[k] !== null && entry[k] !== undefined) {
        if (!isScalar(entry[k])) m.errors.push(`${path}.${k}: must be a single value, not a list or map.`);
        else rawFields[k] = entry[k];
      }
    }
    const pan = panLeaf(rawFields, path);
    if (pan) m.errors.push(`${pan}: looks like it contains a full card number. Only the last 4 digits are accepted anywhere.`);
    const hasBonus = has(entry, "signup_bonus") && entry.signup_bonus !== null;
    if (hasBonus) Object.assign(rawFields, bonusToFields(entry.signup_bonus, `${path}.signup_bonus`, m));
    if (m.errors.length || ref.kind === "error") return finish();

    const clean: Obj = { ...rawFields };
    for (const k of CARD_NUM_FIELDS) if (has(clean, k)) clean[k] = cleanNum(clean[k]);
    try {
      if (has(clean, "bonus_target_spend")) clean.bonus_target_spend = cleanNum(clean.bonus_target_spend);
      if (has(clean, "bonus_spent")) clean.bonus_spent = cleanNum(clean.bonus_spent);
      if (has(clean, "bonus_deadline")) clean.bonus_deadline = strictDate(clean.bonus_deadline, "signup_bonus.deadline");
      if (has(clean, "bonus_done")) clean.bonus_done = toFlag(clean.bonus_done, "signup_bonus.done");
      if (has(clean, "bonus_skipped")) clean.bonus_skipped = toFlag(clean.bonus_skipped, "signup_bonus.skipped");
    } catch (e) {
      m.errors.push(`${path}.signup_bonus: ${(e as Error).message}`);
      return finish();
    }
    if (has(clean, "holder_type")) clean.holder_type = enumNorm(clean.holder_type);
    if (has(clean, "status")) clean.status = enumNorm(clean.status);
    if (has(clean, "card_kind")) clean.card_kind = enumNorm(clean.card_kind);
    if (has(clean, "autopay")) clean.autopay = enumNorm(clean.autopay);
    for (const f of ["is_business", "virtual_card"]) if (has(clean, f)) clean[f] = toFlag(clean[f], f);
    let last4v = "";
    let holder: string | undefined;
    let fullFields: Record<string, string | number | null> = {};
    let provided: Record<string, string | number | null> = {};
    try {
      for (const d of ["opened_on", "balance_as_of", "promo_apr_ends", "closed_on"]) if (has(clean, d)) clean[d] = strictDate(clean[d], d);
      fullFields = parseUserCardFields(clean, false);
      provided = parseUserCardFields(clean, true);
      assertCardDates(String(fullFields.opened_on ?? ""), String(fullFields.closed_on ?? ""));
      last4v = String(fullFields.last4 ?? "");
      holder = has(clean, "holder_type") ? String(fullFields.holder_type) : undefined;
      if (hasBonus) {
        plan.signup_bonus = {
          text: String(fullFields.bonus_text ?? ""), reward: String(fullFields.bonus_reward ?? ""), target_spend: (fullFields.bonus_target_spend as number | null) ?? null,
          deadline: String(fullFields.bonus_deadline ?? ""), spent: (fullFields.bonus_spent as number | null) ?? null, done: Number(fullFields.bonus_done) === 1, skipped: Number(fullFields.bonus_skipped) === 1,
        };
      }
    } catch (e) {
      m.errors.push(`${path}: ${(e as Error).message}`);
      return finish();
    }

    const signupDays = ref.kind === "catalog" ? (ref.card.signup_days ?? null) : null;
    // which wallet card is this?
    const ex = pickExisting(ref, last4v, holder, wallet.cards, m, path, claimed);
    if (ex === "ambiguous") return finish();
    const identity = ref.kind === "catalog" ? `c${ref.card.id}|${last4v}|${last4v ? "" : holder ?? ""}` : `x${lc(ref.kind === "custom" ? ref.bank : "")}|${lc(ref.kind === "custom" ? ref.name : "")}|${last4v}`;
    if (ex === null) {
      if (seenNew.has(identity)) {
        m.errors.push(`${path}: duplicates an earlier card of this file (same card and last4); add \`last4\` to tell them apart.`);
        return finish();
      }
      seenNew.add(identity);
      if (wallet.cards.length + created >= MAX_CARDS) {
        m.errors.push(`${path}: your wallet is limited to ${MAX_CARDS} cards.`);
        return finish();
      }
      created++;
      plan.action = "create";
      // a bonus never has a blank deadline: assume one (flagged) when the file gives none
      plan.fields = withBonusDeadlineDefault(null, fullFields, signupDays);
      if (plan.signup_bonus) plan.signup_bonus.deadline = String(plan.fields.bonus_deadline ?? "");
    } else {
      claimed.add(ex);
      plan.existing_id = ex;
      const cur = wallet.cards.find((u) => u.id === ex)!;
      const next: Record<string, string | number | null> = onConflict === "replace" ? { ...fullFields } : onConflict === "merge" ? { ...provided } : {};
      if (onConflict === "replace") {
        // never blank the identity of the card
        if (!last4v) delete next.last4;
        // a file without signup_bonus must not blank the bonus tracking the user entered
        if (!hasBonus) for (const c of BONUS_COLUMNS) delete next[c];
      }
      const curRec = cur as unknown as Record<string, unknown>;
      Object.assign(next, withBonusDeadlineDefault(curRec as Record<string, unknown>, next, signupDays));
      if (plan.signup_bonus && has(next, "bonus_deadline")) plan.signup_bonus.deadline = String(next.bonus_deadline ?? "");
      for (const k of Object.keys(next)) {
        if (!same(curRec[k], next[k])) {
          // the assumed flag is internal: report it as a change of the deadline
          const label = k === "bonus_deadline_assumed" ? "bonus_deadline" : k;
          if (!plan.changed.includes(label)) plan.changed.push(label);
        } else delete next[k];
      }
      if (plan.kind === "custom" && plan.custom && ref.kind === "custom" && ref.fee !== null && onConflict !== "skip" && cur.custom_fee !== ref.fee) {
        next.custom_fee = ref.fee;
        plan.changed.push("custom_fee");
      }
      plan.fields = next;
    }

    // ---- choices
    const existingBens = ex !== null ? wallet.benefits.get(ex) ?? [] : [];
    if (has(entry, "choices") && entry.choices !== null) {
      if (!isObj(entry.choices)) m.warnings.push(`${path}.choices: must be a map of slot_key to picks; ignored.`);
      else if (ref.kind !== "catalog") m.warnings.push(`${path}.choices: only catalog cards have option lists; ignored (use \`benefits\`).`);
      else {
        const slots = getCardOptions(ref.card.bank, ref.card.name);
        for (const slotKey of Object.keys(entry.choices)) {
          const cp: ChoicePlan = { action: "create", messages: [], slot_key: slotKey, label: slotKey, picks: [], pick_labels: [], valid_to: "", existing: false };
          plan.choices.push(cp);
          try {
            const slot = slots.find((s) => s.key === slotKey);
            if (!slot) throw new ValidationError(`${path}.choices.${slotKey}: this card has no option group "${slotKey}"${slots.length ? ` (available: ${slots.map((s) => s.key).join(", ")})` : " (it has no pick-lists)"}.`);
            cp.label = slot.label;
            const v = entry.choices[slotKey];
            let rawPicks: unknown = v;
            if (isObj(v)) {
              rawPicks = v.picks;
              if (v.valid_to !== undefined && v.valid_to !== null) cp.valid_to = strictDate(v.valid_to, `${path}.choices.${slotKey}.valid_to`);
            }
            const list = (Array.isArray(rawPicks) ? rawPicks : typeof rawPicks === "string" ? [rawPicks] : null);
            if (!list) throw new ValidationError(`${path}.choices.${slotKey}: must be a list of option ids or labels.`);
            const ids: string[] = [];
            for (const p of list) {
              if (!isScalar(p)) throw new ValidationError(`${path}.choices.${slotKey}: each pick must be text.`);
              ids.push(resolvePick(slot, String(p), `${path}.choices.${slotKey}`));
            }
            const uniq = [...new Set(ids)];
            if (uniq.length > slot.picks) throw new ValidationError(`${path}.choices.${slotKey}: pick at most ${slot.picks} (got ${uniq.length}).`);
            cp.picks = uniq;
            cp.pick_labels = uniq.map((id) => slot.options.find((o) => o.id === id)!.label);
            const have = existingBens.filter((b) => b.kind === "choice" && String(b.choice_key).startsWith(`${slotKey}:`));
            cp.existing = have.length > 0;
            const haveIds = have.map((b) => String(b.choice_key).slice(slotKey.length + 1)).sort().join(",");
            const haveTo = have.length ? String(have[0].valid_to ?? "") : "";
            if (!have.length) cp.action = uniq.length ? "create" : "skip";
            else if (onConflict === "skip") cp.action = "skip";
            else cp.action = haveIds === [...uniq].sort().join(",") && haveTo === cp.valid_to ? "skip" : "update";
          } catch (e) {
            cp.action = "error";
            cp.messages = [(e as Error).message];
          }
        }
      }
    }

    // ---- benefits (custom)
    const rawBen: unknown[] = [];
    if (has(entry, "benefits") && entry.benefits !== null) {
      if (Array.isArray(entry.benefits)) rawBen.push(...entry.benefits);
      else m.warnings.push(`${path}.benefits: must be a list; ignored.`);
    }
    if (ref.kind === "custom" && isObj(entry.custom) && Array.isArray(entry.custom.benefits)) rawBen.push(...entry.custom.benefits);
    const hasBenKey = has(entry, "benefits") && Array.isArray(entry.benefits);
    if (rawBen.length > MAX_BENEFITS_PER_CARD) {
      m.errors.push(`${path}.benefits: at most ${MAX_BENEFITS_PER_CARD} per card (got ${rawBen.length}).`);
      return finish();
    }
    const customBens = existingBens.filter((b) => b.kind === "custom");
    const benKey = (cat: unknown, place: unknown, desc: unknown) => `${lc(cat)}|${lc(place)}|${lc(desc)}`;
    const seenBen = new Set<string>();
    const keptBen = new Set<number>();
    rawBen.forEach((rb, bi) => {
      const bp: BenefitPlan = { action: "create", messages: [], index: bi, description: "", category: "", place: "", rate: 0, existing_id: null, changed: [], fields: null };
      plan.benefits.push(bp);
      const bpath = `${path}.benefits[${bi}]`;
      try {
        if (!isObj(rb)) throw new ValidationError(`${bpath}: must be a map.`);
        const bm: Msgs = { errors: [], warnings: [] };
        checkKeys(rb, BENEFIT_KEYS, bpath, bm);
        if (bm.errors.length) throw new ValidationError(bm.errors[0]);
        bp.messages = bm.warnings;
        let f: BenefitInput;
        try {
          f = parseBenefitObj(rb, bm, bpath);
        } catch (e) {
          throw new ValidationError(`${bpath}: ${(e as Error).message}`);
        }
        bp.messages = bm.warnings;
        bp.fields = f; bp.description = f.description; bp.category = f.category; bp.place = f.merchant_place; bp.rate = f.reward_rate;
        const k = benefitKey(f);
        if (seenBen.has(k)) {
          bp.action = "skip";
          bp.messages.push("Duplicate of an earlier benefit in this file.");
          return;
        }
        seenBen.add(k);
        const old = customBens.find((b) => benKey(b.category, b.merchant_place, b.description) === k);
        if (!old) {
          bp.action = "create";
          return;
        }
        bp.existing_id = Number(old.id);
        keptBen.add(Number(old.id));
        if (onConflict === "skip") bp.action = "skip";
        else {
          for (const [col, val] of [["reward_rate", f.reward_rate], ["reward_type", f.reward_type], ["cap", f.cap], ["valid_to", f.valid_to]] as const) {
            if (!same(old[col], val)) bp.changed.push(col);
          }
          bp.action = bp.changed.length ? "update" : "skip";
        }
      } catch (e) {
        bp.action = "error";
        bp.messages = [(e as Error).message];
      }
    });
    if (onConflict === "replace" && hasBenKey && ex !== null) {
      for (const b of customBens) {
        if (!keptBen.has(Number(b.id)) && !plan.benefits.some((x) => x.action === "error")) plan.delete_benefit_ids.push(Number(b.id));
      }
    }

    // ---- offers
    const rawOffers: unknown[] = has(entry, "offers") && entry.offers !== null ? (Array.isArray(entry.offers) ? entry.offers : (m.warnings.push(`${path}.offers: must be a list; ignored.`), [])) : [];
    if (rawOffers.length > MAX_OFFERS_PER_CARD) {
      m.errors.push(`${path}.offers: at most ${MAX_OFFERS_PER_CARD} per card (got ${rawOffers.length}).`);
      return finish();
    }
    const existingOffers = ex !== null ? wallet.offers.get(ex) ?? [] : [];
    const byKey = new Map<string, Record<string, unknown>>();
    for (const o of existingOffers) if (!byKey.has(offerKey(o.title, o.merchant, o.expires_on))) byKey.set(offerKey(o.title, o.merchant, o.expires_on), o);
    const seenOffer = new Map<string, number>();
    const keptOffer = new Set<number>();
    let newOffers = 0;
    rawOffers.forEach((ro, oi) => {
      const op: OfferPlan = { action: "create", messages: [], index: oi, title: "", merchant: "", expires_on: "", amount: 0, kind: "credit", share: 0, existing_id: null, changed: [], fields: {} };
      plan.offers.push(op);
      const opath = `${path}.offers[${oi}]`;
      try {
        if (!isObj(ro)) throw new ValidationError(`${opath}: must be a map.`);
        const om: Msgs = { errors: [], warnings: [] };
        checkKeys(ro, OFFER_KEYS, opath, om);
        if (om.errors.length) throw new ValidationError(om.errors[0]);
        let f: Record<string, string | number>;
        try {
          f = parseOfferObj(ro, false, om, opath);
        } catch (e) {
          throw new ValidationError(`${opath}: ${(e as Error).message}`);
        }
        op.messages = om.warnings;
        const key = offerKey(f.title, f.merchant, f.expires_on);
        op.title = String(f.title); op.merchant = String(f.merchant ?? ""); op.expires_on = String(f.expires_on ?? ""); op.amount = Number(f.amount); op.kind = String(f.kind); op.share = Number(f.share);
        if (seenOffer.has(key)) {
          op.action = "skip";
          op.messages.push(`Duplicate of offers[${seenOffer.get(key)}] in this file.`);
          return;
        }
        seenOffer.set(key, oi);
        if (op.expires_on && op.expires_on < today) op.messages.push("Already expired; it will be added as an expired offer.");
        const old = byKey.get(key);
        if (!old) {
          if (existingOffers.length + newOffers >= MAX_OFFERS_PER_CARD) throw new ValidationError(`${opath}: this card already has ${MAX_OFFERS_PER_CARD} offers.`);
          newOffers++;
          op.action = "create";
          op.fields = f;
          return;
        }
        op.existing_id = Number(old.id);
        keptOffer.add(Number(old.id));
        if (onConflict === "skip") {
          op.action = "skip";
          op.messages.push("Already in your wallet.");
          return;
        }
        // merge: only the fields the file states; replace: every field (omitted -> default)
        let upd: Record<string, string | number>;
        if (onConflict === "replace") upd = f;
        else {
          try {
            upd = parseOfferObj(ro, true, { errors: [], warnings: [] }, opath);
          } catch (e) {
            throw new ValidationError(`${opath}: ${(e as Error).message}`);
          }
        }
        const next: Record<string, string | number> = {};
        for (const k of Object.keys(upd)) {
          if (k === "title" || k === "source") continue;
          if (!same(old[k], upd[k])) {
            next[k] = upd[k];
            op.changed.push(k);
          }
        }
        op.fields = next;
        op.action = op.changed.length ? "update" : "skip";
        if (op.action === "skip") op.messages.push("Already in your wallet, unchanged.");
      } catch (e) {
        op.action = "error";
        op.messages = [(e as Error).message];
      }
    });
    if (onConflict === "replace" && has(entry, "offers") && Array.isArray(entry.offers) && ex !== null && !plan.offers.some((x) => x.action === "error")) {
      // only offers that an earlier import created are replaced; manual and community offers are never deleted
      for (const o of existingOffers) if (String(o.source) === "import" && !keptOffer.has(Number(o.id))) plan.delete_offer_ids.push(Number(o.id));
    }

    // ---- card action
    if (plan.action !== "create") {
      const kids = [...plan.offers, ...plan.benefits, ...plan.choices].some((x) => x.action === "create" || x.action === "update");
      plan.action = plan.changed.length || kids || plan.delete_offer_ids.length || plan.delete_benefit_ids.length ? "update" : "skip";
    }
    finish();
  });

  return {
    on_conflict: onConflict, cards, warnings, counts, has_errors: cards.some((c) => c.action === "error" || c.offers.some((o) => o.action === "error") || c.benefits.some((b) => b.action === "error") || c.choices.some((x) => x.action === "error")),
    wallet_cards_before: wallet.cards.length, wallet_cards_after: wallet.cards.length + created,
  };
}

const benefitKey = (f: BenefitInput) => `${lc(f.category)}|${lc(f.merchant_place)}|${lc(f.description)}`;

function resolvePick(slot: ChoiceSlot, pick: string, path: string): string {
  const p = pick.trim().toLowerCase();
  const byId = slot.options.find((o) => o.id.toLowerCase() === p);
  if (byId) return byId.id;
  const pw = words(pick).join(" ");
  const byLabel = slot.options.filter((o) => o.label.toLowerCase() === p || words(o.label).join(" ") === pw);
  if (byLabel.length === 1) return byLabel[0].id;
  throw new ValidationError(`${path}: "${pick.slice(0, 60)}" is not an option. Valid ids: ${slot.options.map((o) => o.id).join(", ")}.`);
}

// ------------------------------------------------------------------ apply
export type ApplyResult = {
  counts: ImportCounts;
  cards: Array<{ index: number; label: string; action: ImportAction; id: number | null; offers: ImportCounts["offers"]; messages: string[] }>;
  deleted: { offers: number; benefits: number };
  community: { submitted: number; failed: number };
};

const CARD_INSERT_COLS = ["nickname", "last4", "holder_type", "primary_holder", "annual_fee_override", "fee_month", "opened_on", "credit_limit", "statement_day", "due_day", "balance", "balance_as_of", "status", "notes", ...BONUS_COLUMNS, "bonus_deadline_assumed",
  "card_kind", "is_business", "virtual_card", "mobile_wallets", "apr", "promo_apr", "promo_apr_ends", "autopay", "foreign_fee_pct", "closed_on", "annual_fee_day"];
const OFFER_COLS = ["title", "kind", "amount", "cadence", "expires_on", "used", "used_on", "notes", "merchant", "activation_required", "activated", "activated_on", "share"];
const OFFER_INSERT_COLS = [...OFFER_COLS, "source"];
const OFFER_DEFAULTS: Record<string, string | number> = { source: "import", kind: "credit", amount: 0, cadence: "once", expires_on: "", used: 0, used_on: "", notes: "", merchant: "", activation_required: 0, activated: 0, activated_on: "", share: 0 };

/**
 * Write the plan in ONE db.batch (a single transaction: any failure rolls everything back).
 * Every statement carries `user_email=?` through the card it touches, so a plan can never modify
 * another user's rows even if it was edited by hand.
 */
export async function applyImport(email: string, plan: ImportPlan): Promise<ApplyResult> {
  await initDb();
  const db = getDb();
  const run = (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}${Math.random()}`).replace(/-/g, "");
  const stmts: InStatement[] = [];
  const own = "user_card_id IN (SELECT id FROM user_cards WHERE user_email=?)";
  const result: ApplyResult = { counts: emptyCounts(), cards: [], deleted: { offers: 0, benefits: 0 }, community: { submitted: 0, failed: 0 } };
  const created: Array<{ plan: CardPlan; offer: OfferPlan }> = [];
  const todo = plan.cards.filter((c) => c.action === "create" || c.action === "update");

  for (const c of plan.cards) {
    const entry = { index: c.index, label: c.label, action: c.action, id: c.existing_id, offers: { create: 0, update: 0, skip: 0, error: 0 }, messages: c.messages };
    result.cards.push(entry);
    result.counts.cards[c.action]++;
    for (const o of c.offers) { result.counts.offers[o.action]++; entry.offers[o.action]++; }
    for (const b of c.benefits) result.counts.benefits[b.action]++;
    for (const x of c.choices) result.counts.choices[x.action]++;
  }

  let n = 0;
  for (const c of todo) {
    // sel = how child rows find the card: by id (existing) or by a one-batch marker (created here)
    let selSql: string;
    let selArgs: Array<string | number>;
    if (c.action === "create") {
      const marker = `imp:${run}:${n++}`;
      const cols = ["user_email", "card_id", ...CARD_INSERT_COLS.filter((k) => k in c.fields), ...(c.custom ? ["custom_name", "custom_bank", "custom_fee"] : []), "created_at"];
      const vals: Array<string | number | null> = [
        email, c.card_id,
        ...CARD_INSERT_COLS.filter((k) => k in c.fields).map((k) => c.fields[k]),
        ...(c.custom ? [c.custom.name, c.custom.bank, c.custom.fee] : []),
        marker,
      ];
      stmts.push({ sql: `INSERT INTO user_cards (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`, args: vals });
      selSql = "user_email=? AND created_at=?";
      selArgs = [email, marker];
    } else {
      if (c.existing_id === null) continue;
      const keys = Object.keys(c.fields);
      if (keys.length) {
        stmts.push({
          sql: `UPDATE user_cards SET ${keys.map((k) => `${k}=?`).join(", ")}, updated_at=datetime('now') WHERE id=? AND user_email=?`,
          args: [...keys.map((k) => c.fields[k]), c.existing_id, email],
        });
      }
      selSql = "id=? AND user_email=?";
      selArgs = [c.existing_id, email];
    }

    // choices
    for (const ch of c.choices) {
      if (ch.action !== "create" && ch.action !== "update") continue;
      const slot = getCardOptions(c.bank, c.name).find((s) => s.key === ch.slot_key);
      if (!slot) continue;
      if (c.existing_id !== null) {
        const prefix = `${ch.slot_key}:`;
        stmts.push({
          sql: `DELETE FROM user_card_benefits WHERE user_card_id=? AND kind='choice' AND substr(choice_key,1,?)=? AND ${own}`,
          args: [c.existing_id, prefix.length, prefix, email],
        });
      }
      for (const r of choiceToBenefits(slot, ch.picks, "", ch.valid_to)) {
        stmts.push({
          sql: `INSERT INTO user_card_benefits (user_card_id, category, merchant_place, reward_rate, reward_type, cap, description, kind, choice_key, valid_from, valid_to) SELECT id,?,?,?,?,?,?,?,?,?,? FROM user_cards WHERE ${selSql}`,
          args: [r.category, r.merchant_place, r.reward_rate, r.reward_type, r.cap, r.description, r.kind, r.choice_key, r.valid_from, r.valid_to, ...selArgs],
        });
      }
    }
    // custom benefits
    for (const b of c.benefits) {
      if (!b.fields) continue;
      const f = b.fields;
      if (b.action === "create") {
        stmts.push({
          sql: `INSERT INTO user_card_benefits (user_card_id, category, merchant_place, reward_rate, reward_type, cap, description, kind, valid_to) SELECT id,?,?,?,?,?,?,'custom',? FROM user_cards WHERE ${selSql}`,
          args: [f.category, f.merchant_place, f.reward_rate, f.reward_type, f.cap, f.description, f.valid_to, ...selArgs],
        });
      } else if (b.action === "update" && b.existing_id !== null && c.existing_id !== null) {
        stmts.push({
          sql: `UPDATE user_card_benefits SET reward_rate=?, reward_type=?, cap=?, valid_to=? WHERE id=? AND user_card_id=? AND ${own}`,
          args: [f.reward_rate, f.reward_type, f.cap, f.valid_to, b.existing_id, c.existing_id, email],
        });
      }
    }
    for (const id of c.delete_benefit_ids) {
      if (c.existing_id === null) break;
      stmts.push({ sql: `DELETE FROM user_card_benefits WHERE id=? AND user_card_id=? AND kind='custom' AND ${own}`, args: [id, c.existing_id, email] });
      result.deleted.benefits++;
    }
    // offers
    for (const o of c.offers) {
      if (o.action === "create") {
        const vals = OFFER_INSERT_COLS.map((k) => (k in o.fields ? o.fields[k] : OFFER_DEFAULTS[k]));
        stmts.push({
          sql: `INSERT INTO user_card_offers (user_card_id, ${OFFER_INSERT_COLS.join(",")}) SELECT id,${OFFER_INSERT_COLS.map(() => "?").join(",")} FROM user_cards WHERE ${selSql}`,
          args: [...vals, ...selArgs],
        });
        created.push({ plan: c, offer: o });
      } else if (o.action === "update" && o.existing_id !== null && c.existing_id !== null) {
        const keys = Object.keys(o.fields).filter((k) => OFFER_COLS.includes(k) && k !== "title");
        if (keys.length) {
          stmts.push({
            sql: `UPDATE user_card_offers SET ${keys.map((k) => `${k}=?`).join(", ")} WHERE id=? AND user_card_id=? AND ${own}`,
            args: [...keys.map((k) => o.fields[k]), o.existing_id, c.existing_id, email],
          });
        }
      }
    }
    for (const id of c.delete_offer_ids) {
      if (c.existing_id === null) break;
      stmts.push({ sql: `DELETE FROM user_card_offers WHERE id=? AND user_card_id=? AND source='import' AND ${own}`, args: [id, c.existing_id, email] });
      result.deleted.offers++;
    }
  }
  if (todo.some((c) => c.action === "create")) {
    stmts.push({ sql: "UPDATE user_cards SET created_at=datetime('now') WHERE user_email=? AND created_at LIKE ?", args: [email, `imp:${run}:%`] });
  }

  if (stmts.length) {
    try {
      await db.batch(stmts, "write");
    } catch (e) {
      throw new Error(`The import failed and was rolled back; nothing was changed. (${firstLine(e).replace(/[0-9]{8,}/g, "…")})`);
    }
  }

  // look up the ids of what was just created (for the result list and community links)
  const fresh = await listWalletCards(email);
  for (const r of result.cards) {
    const c = plan.cards[r.index];
    if (c.action === "create") {
      const key = (u: { card_id: number | null; last4: string; custom_name: string; custom_bank: string }) =>
        c.kind === "catalog" ? u.card_id === c.card_id && u.last4 === String(c.fields.last4 ?? "") : u.card_id === null && lc(u.custom_name) === lc(c.name) && lc(u.custom_bank) === lc(c.bank) && u.last4 === String(c.fields.last4 ?? "");
      r.id = fresh.filter(key).sort((a, b) => b.id - a.id)[0]?.id ?? null;
    }
  }

  // anonymous community sharing: best effort, never fails or rolls back the import
  await shareCreatedOffers(email, plan, result, created, fresh);
  return result;
}

type CommunityFn = (email: string, cardCatalogId: number, o: {
  title: string; kind: string; amount: number; merchant?: string; expires_on?: string; activation_required?: number | boolean;
  min_spend?: number; max_reward?: number; notes?: string;
}) => Promise<{ community_id: number; status: string; report_count: number; is_new: boolean } | null>;

async function shareCreatedOffers(
  email: string, plan: ImportPlan, result: ApplyResult, created: Array<{ plan: CardPlan; offer: OfferPlan }>,
  wallet: Array<{ id: number; card_id: number | null; last4: string }>
): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const eligible = created.filter((x) => x.plan.kind === "catalog" && x.plan.card_id !== null && x.offer.share === 1 && !(x.offer.expires_on && x.offer.expires_on < today));
  if (!eligible.length) return;
  let fn: CommunityFn | null = null;
  try {
    const mod = (await import("./community-offers")) as { submitCommunityOffer?: CommunityFn };
    fn = typeof mod.submitCommunityOffer === "function" ? mod.submitCommunityOffer : null;
  } catch {
    fn = null; // module not available: skip silently
  }
  if (!fn) return;
  const db = getDb();
  for (const { plan: cp, offer } of eligible) {
    try {
      // submit only the terms of the offer: never the notes (they may name the page or account) and no identity
      const out = await fn(email, cp.card_id as number, {
        title: offer.title, kind: offer.kind, amount: offer.amount, merchant: offer.merchant || undefined, expires_on: offer.expires_on || undefined,
        activation_required: Number(offer.fields.activation_required ?? 0),
      });
      if (out) {
        result.community.submitted++;
        const uc = result.cards[cp.index]?.id ?? wallet.find((u) => u.card_id === cp.card_id)?.id ?? null;
        if (uc !== null) {
          await db.execute({
            sql: `UPDATE user_card_offers SET community_id=? WHERE user_card_id=? AND community_id IS NULL AND lower(title)=? AND lower(merchant)=? AND expires_on=? AND user_card_id IN (SELECT id FROM user_cards WHERE user_email=?)`,
            args: [out.community_id, uc, lc(offer.title), lc(offer.merchant), offer.expires_on, email],
          });
        }
      }
    } catch {
      result.community.failed++;
    }
  }
}

// ------------------------------------------------------------------ public views of a plan
/** Plan without internal ids/fields, safe and small enough to return to the browser. */
export function publicPlan(plan: ImportPlan) {
  return {
    on_conflict: plan.on_conflict,
    has_errors: plan.has_errors,
    warnings: plan.warnings,
    counts: plan.counts,
    wallet_cards_before: plan.wallet_cards_before,
    wallet_cards_after: plan.wallet_cards_after,
    cards: plan.cards.map((c) => ({
      index: c.index, label: c.label, action: c.action, kind: c.kind, match: c.match, messages: c.messages, candidates: c.candidates,
      existing: c.existing_id !== null, changed: c.changed, signup_bonus: c.signup_bonus,
      removes: { offers: c.delete_offer_ids.length, benefits: c.delete_benefit_ids.length },
      choices: c.choices.map((x) => ({ slot_key: x.slot_key, label: x.label, action: x.action, picks: x.pick_labels, messages: x.messages })),
      benefits: c.benefits.map((b) => ({ index: b.index, action: b.action, description: b.description, category: b.category, place: b.place, rate: b.rate, changed: b.changed, messages: b.messages })),
      offers: c.offers.map((o) => ({ index: o.index, action: o.action, title: o.title, merchant: o.merchant, expires_on: o.expires_on, amount: o.amount, kind: o.kind, changed: o.changed, messages: o.messages })),
    })),
  };
}

// ------------------------------------------------------------------ export (round-trips through planImport)
const pruneEmpty = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ""));

export async function buildWalletExportDoc(email: string): Promise<Record<string, unknown>> {
  await initDb();
  const db = getDb();
  const wallet = await listWalletCards(email);
  const ids = wallet.map((c) => c.id);
  const offers = ids.length
    ? (await db.execute({ sql: `SELECT o.* FROM user_card_offers o JOIN user_cards u ON u.id=o.user_card_id WHERE u.user_email=? AND o.user_card_id IN (${ids.map(() => "?").join(",")}) ORDER BY o.id`, args: [email, ...ids] })).rows
    : [];
  const cards = wallet.map((c) => {
    const entry: Record<string, unknown> = {};
    if (c.card) entry.card = { bank: c.card.bank, name: c.card.name };
    else entry.custom = pruneEmpty({ name: c.custom_name, bank: c.custom_bank, annual_fee: c.custom_fee });
    Object.assign(entry, pruneEmpty({
      holder_type: c.holder_type, primary_holder: c.primary_holder, nickname: c.nickname, last4: c.last4, annual_fee_override: c.annual_fee_override,
      fee_month: c.fee_month, opened_on: c.opened_on, credit_limit: c.credit_limit, statement_day: c.statement_day, due_day: c.due_day,
      balance: c.balance, balance_as_of: c.balance_as_of, status: c.status, notes: c.notes,
      // kind and terms: defaults (credit, no flags, autopay none) are left out so the file stays short
      card_kind: c.card_kind !== "credit" ? c.card_kind : null,
      is_business: c.is_business ? true : null,
      virtual_card: c.virtual_card ? true : null,
      mobile_wallets: c.mobile_wallets || null,
      apr: c.apr, promo_apr: c.promo_apr, promo_apr_ends: c.promo_apr_ends, autopay: c.autopay !== "none" ? c.autopay : null,
      foreign_fee_pct: c.foreign_fee_pct, closed_on: c.closed_on, annual_fee_day: c.annual_fee_day,
    }));
    const bonus = pruneEmpty({
      text: c.bonus_text, reward: c.bonus_reward, target_spend: c.bonus_target_spend, deadline: c.bonus_deadline_assumed ? "" : c.bonus_deadline, spent: c.bonus_spent,
      done: Number(c.bonus_done) === 1 ? true : null,
      skipped: Number(c.bonus_skipped) === 1 ? true : null,
    });
    if (Object.keys(bonus).length) entry.signup_bonus = bonus;
    const choices: Record<string, unknown> = {};
    const bySlot = new Map<string, { picks: string[]; valid_to: string }>();
    for (const b of c.user_benefits.filter((x) => x.kind === "choice")) {
      const i = b.choice_key.indexOf(":");
      if (i < 0) continue;
      const slot = b.choice_key.slice(0, i);
      const g = bySlot.get(slot) ?? { picks: [], valid_to: b.valid_to };
      g.picks.push(b.choice_key.slice(i + 1));
      bySlot.set(slot, g);
    }
    for (const [slot, g] of bySlot) choices[slot] = g.valid_to ? { picks: g.picks, valid_to: g.valid_to } : g.picks;
    if (bySlot.size) entry.choices = choices;
    const custom = c.user_benefits.filter((x) => x.kind === "custom");
    if (custom.length) {
      entry.benefits = custom.map((b) => pruneEmpty({ category: b.category, place: b.merchant_place, rate: b.reward_rate, reward_type: b.reward_type, cap: b.cap, description: b.description, valid_to: b.valid_to }));
    }
    const mine = offers.filter((o) => Number(o.user_card_id) === c.id);
    if (mine.length) {
      entry.offers = mine.map((o) => pruneEmpty({
        title: o.title, kind: o.kind, amount: Number(o.amount), cadence: o.cadence, expires_on: o.expires_on, merchant: o.merchant,
        activation_required: Number(o.activation_required) === 1, activated: Number(o.activated) === 1, activated_on: o.activated_on,
        used: Number(o.used) === 1, used_on: o.used_on, notes: o.notes, share: Number(o.share) !== 0,
        source: String(o.source) === "manual" ? "manual" : "",
      }));
    }
    return entry;
  });
  return { khagna_wallet: FORMAT_VERSION, exported_at: new Date().toISOString(), generated_by: "khagna wallet export", cards };
}

export function dumpWalletYaml(doc: Record<string, unknown>): string {
  const head = "# Khagna wallet file (format 1). Re-import it on the Wallet page (Import), or edit it and import again.\n# Never add full card numbers, CVV, passwords or account numbers: only the last 4 digits are accepted.\n";
  return head + dump(doc, { lineWidth: 100 });
}
