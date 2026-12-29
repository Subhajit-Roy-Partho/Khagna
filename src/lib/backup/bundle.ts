// Backup bundle (docs/26): the file a holder keeps on their own device or in their own Google Drive.
// Pure and client-safe: no network, no storage, no DOM. Everything here also runs under Node (unit tests).
//
// Bundle v1 = {format, version, created_at, wallet, wallet_yaml, device_docs, ai}.
//   wallet       the object GET /api/wallet/export?format=json returns (cards, offers, transactions, labels, rules): the
//                complete readable record of the account's wallet
//   wallet_yaml  the text GET /api/wallet/export?format=yaml returns: the ONLY form POST /api/wallet/import accepts
//                (the JSON export is a raw table dump, not the import format; see docs/26). It restores cards, offers,
//                sign-up bonuses, picks and custom benefits.
//   device_docs  the "on this device" documents (docs/25, device-vault.ts)
//   ai           provider, model and endpoint only. The API key is NEVER part of a backup: no function here accepts one.
//
// A passphrase wraps the whole bundle in AES-GCM (key from PBKDF2-SHA256, 250k rounds). The packed text is the same
// "v1.salt.iv.ciphertext" form as encryptText() in ../ai/settings.ts and the two are interchangeable; this module has
// its own copy only because that one builds base64 with a spread (String.fromCharCode(...bytes)), which overflows the
// call stack for multi-megabyte data such as a wallet with tens of thousands of transactions.
import type { VaultDoc } from "../device-vault";

export const BACKUP_FORMAT = "khagna-backup";
export const ENCRYPTED_FORMAT = "khagna-backup-encrypted";
export const BACKUP_VERSION = 1;
/** Hard cap for one backup file (as text), plain or encrypted. */
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;
export const MAX_DEVICE_DOCS = 2000;
/** The wallet import route refuses files above this (src/lib/wallet-import.ts MAX_FILE_BYTES). */
export const MAX_WALLET_YAML_BYTES = 512 * 1024;
export const MIN_PASSPHRASE = 8;

const MAX_DOC_TXNS = 2000;
const MAX_DOC_OFFERS = 500;
const MAX_DOC_NOTES = 200;
const LIMITS = { cards: 200, offers: 10_000, transactions: 50_000, labels: 2_000, rules: 2_000 } as const;

type Rec = Record<string, unknown>;
export type WalletExport = {
  exported_at: string;
  cards: Rec[];
  offers: Rec[];
  transactions: Rec[];
  labels: Rec[];
  rules: Rec[];
};
export type AiPublic = { provider: string; model: string; baseUrl: string };
export type BackupBundle = {
  format: typeof BACKUP_FORMAT;
  version: 1;
  created_at: string;
  wallet: WalletExport | null;
  wallet_yaml: string | null;
  device_docs: VaultDoc[];
  ai: AiPublic | null;
};
export type BundleParts = {
  wallet?: unknown;
  walletYaml?: string | null;
  deviceDocs?: unknown[];
  /** only provider, model and baseUrl are read; anything else (such as a key) is ignored */
  ai?: { provider?: unknown; model?: unknown; baseUrl?: unknown } | null;
};
export type ParseResult =
  | { ok: true; bundle: BackupBundle; wasEncrypted: boolean }
  | { ok: false; error: string; needsPassphrase?: boolean };
export type BundleSummary = {
  created_at: string;
  has_wallet: boolean;
  has_wallet_file: boolean;
  cards: number;
  offers: number;
  transactions: number;
  labels: number;
  rules: number;
  device_docs: number;
  device_doc_transactions: number;
  has_ai: boolean;
};

class BundleError extends Error {}
const fail = (m: string): never => {
  throw new BundleError(m);
};

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;
const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(CTRL, "").slice(0, max) : "");
const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

// ---------------------------------------------------------------- validation (strict shapes, unknown keys dropped)
const DOC_KINDS = ["statement", "transactions", "card", "offers", "other"] as const;
const TXN_KINDS = ["purchase", "refund", "payment", "fee", "interest", "other"] as const;

function cleanDoc(raw: unknown, i: number): VaultDoc {
  const where = `Device document ${i + 1}`;
  if (!isRec(raw)) return fail(`${where} is not an object.`);
  if (typeof raw.id !== "string" || !raw.id.trim() || raw.id.length > 100) return fail(`${where} has no valid id.`);
  if (typeof raw.title !== "string") return fail(`${where} has no title.`);
  if (typeof raw.created_at !== "string" || !raw.created_at) return fail(`${where} has no created_at.`);
  if (typeof raw.card_label !== "string") return fail(`${where} has no card_label.`);
  const x = raw.extraction;
  if (!isRec(x) || !Array.isArray(x.transactions)) return fail(`${where} has no extraction with a transactions list.`);
  if (x.transactions.length > MAX_DOC_TXNS) return fail(`${where} has too many transactions.`);
  const card = isRec(x.card) ? x.card : {};
  const st = isRec(x.statement) ? x.statement : {};
  const transactions = x.transactions.map((t, k) => {
    if (!isRec(t)) return fail(`${where}, transaction ${k + 1} is not an object.`);
    if (typeof t.amount !== "number" || !Number.isFinite(t.amount)) return fail(`${where}, transaction ${k + 1} has no numeric amount.`);
    return {
      date: str(t.date, 10),
      merchant: str(t.merchant, 200),
      amount: t.amount,
      category: str(t.category, 30),
      kind: (TXN_KINDS as readonly string[]).includes(t.kind as string) ? (t.kind as VaultDoc["extraction"]["transactions"][number]["kind"]) : "other",
    };
  });
  const offersIn = Array.isArray(x.offers) ? x.offers : [];
  if (offersIn.length > MAX_DOC_OFFERS) return fail(`${where} has too many offers.`);
  const offers = offersIn.map((o, k) => {
    if (!isRec(o)) return fail(`${where}, offer ${k + 1} is not an object.`);
    return {
      title: str(o.title, 200),
      merchant: str(o.merchant, 200),
      amount: numOrNull(o.amount) ?? 0,
      expires_on: str(o.expires_on, 10),
      activation_required: o.activation_required === true,
    };
  });
  const notes = (Array.isArray(x.notes) ? x.notes : []).slice(0, MAX_DOC_NOTES).filter((n): n is string => typeof n === "string").map((n) => str(n, 500));
  return {
    id: raw.id.trim(),
    title: str(raw.title, 300),
    created_at: str(raw.created_at, 40),
    card_label: str(raw.card_label, 200),
    extraction: {
      doc_kind: (DOC_KINDS as readonly string[]).includes(x.doc_kind as string) ? (x.doc_kind as VaultDoc["extraction"]["doc_kind"]) : "other",
      card: { issuer: str(card.issuer, 100), name: str(card.name, 200), last4: str(card.last4, 4) },
      statement: {
        period_start: str(st.period_start, 10),
        period_end: str(st.period_end, 10),
        due_date: str(st.due_date, 10),
        new_balance: numOrNull(st.new_balance),
        minimum_payment: numOrNull(st.minimum_payment),
        credit_limit: numOrNull(st.credit_limit),
        apr: numOrNull(st.apr),
      },
      transactions,
      offers,
      notes,
    },
  };
}

function cleanWallet(raw: unknown): WalletExport | null {
  if (raw === null || raw === undefined) return null;
  if (!isRec(raw)) return fail("The wallet part of the backup is not an object.");
  const out: WalletExport = { exported_at: str(raw.exported_at, 40), cards: [], offers: [], transactions: [], labels: [], rules: [] };
  for (const k of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const v = raw[k];
    if (v === undefined || v === null) continue;
    if (!Array.isArray(v)) return fail(`The wallet part has a "${k}" entry that is not a list.`);
    if (v.length > LIMITS[k]) return fail(`The wallet part has too many ${k}.`);
    for (const e of v) if (!isRec(e)) return fail(`The wallet part has a "${k}" entry that is not an object.`);
    out[k] = v as Rec[];
  }
  return out;
}

function cleanAi(raw: unknown): AiPublic | null {
  if (raw === null || raw === undefined) return null;
  if (!isRec(raw)) return fail("The AI settings part of the backup is not an object.");
  return { provider: str(raw.provider, 40), model: str(raw.model, 120), baseUrl: str(raw.baseUrl, 300) };
}

function cleanYaml(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (typeof raw !== "string") return fail("The wallet file part of the backup is not text.");
  if (new TextEncoder().encode(raw).length > MAX_WALLET_YAML_BYTES) return fail("The wallet file part is larger than the wallet importer accepts (512 KB).");
  return raw;
}

/** Validate an unknown value as bundle v1 and return a clean copy (unknown keys dropped). Throws BundleError. */
function validateBundle(raw: unknown): BackupBundle {
  if (!isRec(raw) || raw.format !== BACKUP_FORMAT) return fail("This is not a Khagna backup file.");
  if (raw.version !== BACKUP_VERSION) {
    return fail(typeof raw.version === "number" && raw.version > BACKUP_VERSION ? "This backup was made by a newer version of Khagna. Update the app and try again." : "Unsupported backup version.");
  }
  const docsIn = raw.device_docs === undefined || raw.device_docs === null ? [] : raw.device_docs;
  if (!Array.isArray(docsIn)) return fail("The device documents part is not a list.");
  if (docsIn.length > MAX_DEVICE_DOCS) return fail(`The backup has more than ${MAX_DEVICE_DOCS} device documents.`);
  const seen = new Set<string>();
  const docs = docsIn.map((d, i) => cleanDoc(d, i)).filter((d) => (seen.has(d.id) ? false : (seen.add(d.id), true)));
  return {
    format: BACKUP_FORMAT,
    version: 1,
    created_at: str(raw.created_at, 40),
    wallet: cleanWallet(raw.wallet),
    wallet_yaml: cleanYaml(raw.wallet_yaml),
    device_docs: docs,
    ai: cleanAi(raw.ai),
  };
}

// ---------------------------------------------------------------- build / summarize
/** Assemble a bundle from what the caller collected. Throws Error when a part is malformed. */
export function buildBundle(parts: BundleParts, now: Date = new Date()): BackupBundle {
  try {
    return validateBundle({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      created_at: now.toISOString(),
      wallet: parts.wallet ?? null,
      wallet_yaml: parts.walletYaml ?? null,
      device_docs: parts.deviceDocs ?? [],
      // pick the three public fields; a key passed by mistake in the same object is never copied
      ai: parts.ai ? { provider: parts.ai.provider, model: parts.ai.model, baseUrl: parts.ai.baseUrl } : null,
    });
  } catch (e) {
    throw e instanceof BundleError ? new Error(e.message) : e;
  }
}

export function summarize(b: BackupBundle): BundleSummary {
  const w = b.wallet;
  return {
    created_at: b.created_at,
    has_wallet: !!w,
    has_wallet_file: !!b.wallet_yaml,
    cards: w?.cards.length ?? 0,
    offers: w?.offers.length ?? 0,
    transactions: w?.transactions.length ?? 0,
    labels: w?.labels.length ?? 0,
    rules: w?.rules.length ?? 0,
    device_docs: b.device_docs.length,
    device_doc_transactions: b.device_docs.reduce((n, d) => n + d.extraction.transactions.length, 0),
    has_ai: !!b.ai,
  };
}

// ---------------------------------------------------------------- encryption (WebCrypto; same packed form as ../ai/settings.ts)
const PBKDF2_ROUNDS = 250_000;
const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

function toB64(u: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(u.subarray(i, i + 0x8000)));
  return btoa(s);
}
function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
async function deriveKey(pass: string, salt: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("This browser cannot encrypt (WebCrypto is unavailable). Open Khagna over HTTPS.");
  const base = await subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
  return subtle.deriveKey({ name: "PBKDF2", salt: salt as BufferSource, iterations: PBKDF2_ROUNDS, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, usage);
}
/** "v1.salt.iv.ciphertext", compatible with encryptText() of ../ai/settings.ts. */
export async function encryptLarge(plain: string, pass: string): Promise<string> {
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt, ["encrypt"]);
  const ct = new Uint8Array(await globalThis.crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, enc.encode(plain)));
  return `v1.${toB64(salt)}.${toB64(iv)}.${toB64(ct)}`;
}
/** Throws "Wrong passphrase, or the data is damaged." on a wrong passphrase or any damage. */
export async function decryptLarge(packed: string, pass: string): Promise<string> {
  const [v, s, i, c, extra] = packed.split(".");
  if (v !== "v1" || !s || !i || !c || extra !== undefined) throw new Error("Unrecognised encrypted data.");
  let salt: Uint8Array, iv: Uint8Array, ct: Uint8Array;
  try {
    salt = fromB64(s);
    iv = fromB64(i);
    ct = fromB64(c);
  } catch {
    throw new Error("Unrecognised encrypted data.");
  }
  if (salt.length !== 16 || iv.length !== 12) throw new Error("Unrecognised encrypted data.");
  const key = await deriveKey(pass, salt, ["decrypt"]);
  try {
    return dec.decode(await globalThis.crypto.subtle.decrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, ct as BufferSource));
  } catch {
    throw new Error("Wrong passphrase, or the data is damaged.");
  }
}

// ---------------------------------------------------------------- serialize / parse
/**
 * File text for a bundle. With a passphrase (at least 8 characters) the text is the encrypted wrapper
 * {format:"khagna-backup-encrypted", version:1, data:"v1.salt.iv.ct"}; without one it is the readable bundle.
 * Throws Error when the result would exceed MAX_BACKUP_BYTES.
 */
export async function serialize(bundle: BackupBundle, passphrase?: string): Promise<string> {
  let text = JSON.stringify(validateBundleSafe(bundle));
  if (passphrase) {
    if (passphrase.length < MIN_PASSPHRASE) throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE} characters.`);
    text = JSON.stringify({ format: ENCRYPTED_FORMAT, version: BACKUP_VERSION, data: await encryptLarge(text, passphrase) });
  }
  if (enc.encode(text).length > MAX_BACKUP_BYTES) throw new Error("The backup is larger than 20 MB. Leave out some parts (for example back up the device documents separately).");
  return text;
}
function validateBundleSafe(b: BackupBundle): BackupBundle {
  try {
    return validateBundle(b);
  } catch (e) {
    throw e instanceof BundleError ? new Error(e.message) : e;
  }
}

/** True when the text is an encrypted backup wrapper (cheap check, no passphrase needed). */
export function isEncryptedBackup(text: string): boolean {
  if (text.length > MAX_BACKUP_BYTES + 16) return false;
  try {
    const j = JSON.parse(text.replace(/^﻿/, "")) as unknown;
    return isRec(j) && j.format === ENCRYPTED_FORMAT;
  } catch {
    return false;
  }
}

/** Read a backup file. Never throws; wrong passphrase, damage, wrong file and oversize input all come back as {ok:false,error}. */
export async function parseBackup(text: string, passphrase?: string): Promise<ParseResult> {
  try {
    if (typeof text !== "string" || !text.trim()) return { ok: false, error: "The file is empty." };
    if (text.length > MAX_BACKUP_BYTES || enc.encode(text).length > MAX_BACKUP_BYTES) return { ok: false, error: "The file is larger than 20 MB, so it is not a Khagna backup." };
    let j: unknown;
    try {
      j = JSON.parse(text.replace(/^﻿/, ""));
    } catch {
      return { ok: false, error: "This file is not a Khagna backup (it is not valid JSON), or it is damaged." };
    }
    if (isRec(j) && j.format === ENCRYPTED_FORMAT) {
      if (j.version !== BACKUP_VERSION) return { ok: false, error: "Unsupported backup version." };
      if (typeof j.data !== "string") return { ok: false, error: "The encrypted backup is damaged." };
      if (!passphrase) return { ok: false, needsPassphrase: true, error: "This backup is encrypted. Enter its passphrase." };
      let inner: string;
      try {
        inner = await decryptLarge(j.data, passphrase);
      } catch (e) {
        const m = (e as Error).message;
        return { ok: false, needsPassphrase: m.startsWith("Wrong"), error: m };
      }
      let ij: unknown;
      try {
        ij = JSON.parse(inner);
      } catch {
        return { ok: false, error: "The decrypted data is not a valid backup." };
      }
      return { ok: true, bundle: validateBundle(ij), wasEncrypted: true };
    }
    return { ok: true, bundle: validateBundle(j), wasEncrypted: false };
  } catch (e) {
    return { ok: false, error: e instanceof BundleError ? e.message : "The backup could not be read." };
  }
}

// ---------------------------------------------------------------- file names
/** khagna-backup-2026-12-27T153045Z.json (encrypted: ...-enc.json). Matches Drive's khagna-backup-*.json filter. */
export function backupFileName(encrypted: boolean, now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/\.\d+Z$/, "Z").replace(/:/g, "");
  return `khagna-backup-${stamp}${encrypted ? "-enc" : ""}.json`;
}

// ---------------------------------------------------------------- wallet restore helpers
export type TxnRestoreRow = {
  posted_on: string;
  merchant: string;
  amount: number;
  category?: string;
  note?: string;
  external_id?: string;
  labels?: string[];
  card: string;
  excluded?: boolean;
  reviewed?: boolean;
};

/** Deterministic 53-bit string hash (cyrb53). Used for restore ids; not for security. */
function cyrb53(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
const flagOn = (v: unknown): boolean => v === true || v === 1;

function realDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
const CATEGORY_IDS = ["grocery", "dining", "fuel", "travel", "online", "pharmacy", "shopping", "utilities", "transit", "entertainment", "other"];

/**
 * Rows for POST /api/wallet/transactions/import built from the bundle's wallet.transactions. Each row names its card by
 * last 4 digits (when unique in the backup) or by nickname / display name, which is how that route matches cards, so
 * restore the cards first. Rows the route would reject (bad date, zero amount, over-long text) are skipped and counted:
 * one bad row would otherwise fail a whole chunk. Re-sending the same rows is safe: the route de-duplicates.
 */
export function transactionRestoreRows(b: BackupBundle): { rows: TxnRestoreRow[]; skipped: number } {
  const w = b.wallet;
  if (!w) return { rows: [], skipped: 0 };
  const ref = new Map<number, string>();
  const last4Count = new Map<string, number>();
  for (const c of w.cards) if (typeof c.last4 === "string" && c.last4) last4Count.set(c.last4, (last4Count.get(c.last4) ?? 0) + 1);
  for (const c of w.cards) {
    const id = Number(c.id);
    if (!Number.isInteger(id)) continue;
    const l4 = typeof c.last4 === "string" ? c.last4 : "";
    const name = (typeof c.nickname === "string" && c.nickname) || (typeof c.display_name === "string" && c.display_name) || "";
    const r = l4 && last4Count.get(l4) === 1 ? l4 : name;
    if (r) ref.set(id, r.slice(0, 80));
  }
  const rows: TxnRestoreRow[] = [];
  let skipped = 0;
  // Rows without an external_id (manual entries) get one derived from their content and their occurrence number across the
  // WHOLE backup. Restore sends the rows in chunks, and the server cannot tell an identical row in chunk 2 from a repeat of
  // chunk 1 unless the id says which occurrence it is. The same backup therefore always yields the same ids.
  const occurrence = new Map<string, number>();
  for (const t of w.transactions) {
    const card = ref.get(Number(t.user_card_id));
    const merchant = typeof t.merchant === "string" ? t.merchant.replace(/\s+/g, " ").trim() : "";
    const amount = typeof t.amount === "number" ? t.amount : NaN;
    const note = typeof t.note === "string" ? t.note.trim() : "";
    const ext = typeof t.external_id === "string" ? t.external_id : "";
    if (!card || typeof t.posted_on !== "string" || !realDate(t.posted_on) || !merchant || merchant.length > 200 || !Number.isFinite(amount) || amount === 0 || Math.abs(amount) >= 10_000_000 || note.length > 200 || ext.length > 100) {
      skipped++;
      continue;
    }
    const labels = Array.isArray(t.labels) ? t.labels.filter((x): x is string => typeof x === "string" && x.trim().length > 0 && x.trim().length <= 40).slice(0, 10) : [];
    const row: TxnRestoreRow = { posted_on: t.posted_on, merchant, amount, card };
    if (typeof t.category === "string" && CATEGORY_IDS.includes(t.category)) row.category = t.category;
    if (note) row.note = note;
    if (labels.length) row.labels = labels;
    if (flagOn(t.excluded)) row.excluded = true;
    if (flagOn(t.reviewed)) row.reviewed = true;
    if (ext) {
      row.external_id = ext;
    } else {
      const key = `${card}|${t.posted_on}|${amount.toFixed(2)}|${merchant.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
      const n = occurrence.get(key) ?? 0;
      occurrence.set(key, n + 1);
      row.external_id = `r:${cyrb53(`${key}|${n}`)}`;
    }
    rows.push(row);
  }
  return { rows, skipped };
}

export function chunk<T>(a: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n));
  return out;
}

/** "12 days ago" style text for the last-backup line. */
export function ageText(iso: string, now: Date = new Date()): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const mins = Math.floor((now.getTime() - t) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.floor(hrs / 24);
  if (days < 60) return `${days} day${days === 1 ? "" : "s"} ago`;
  const months = Math.floor(days / 30);
  return `${months} months ago`;
}
