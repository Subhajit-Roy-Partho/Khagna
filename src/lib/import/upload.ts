// Server side of the file import (docs/29): read each file with detect.ts, find the card or bank account it belongs
// to, count what is new, and (unless dry_run) save through the same functions the other routes use.
import { getDb, initDb } from "../db";
import { createAccount, insertAccountTransactions, listAccounts, updateAccount } from "../accounts-store";
import { redactAccountNumbers } from "../accounts-validate";
import { MAX_ACCOUNT_TXNS_PER_USER, type BankAccount } from "../accounts-types";
import { importRows } from "../txn-import";
import { TxnBadRequest } from "../txn-store";
import type { CsvMapping } from "../txn-csv";
import type { WalletCard } from "../wallet-types";
import { listWalletCards } from "../wallet-server";
import { ValidationError, parseUserCardFields } from "../wallet-validate";
import { MAX_UPLOAD_ROWS, dateRange, detectFile, type ParsedGroup } from "./detect";

export const MAX_FILES_PER_REQUEST = 10;
const MAX_CARDS = 100;

export type CreateTarget = { bank: string; name: string; type?: string; last4?: string };
export type UploadItem = {
  name: string;
  content: string;
  group?: string;
  card_id?: number;
  account_id?: number;
  create?: CreateTarget;
  kind?: "card" | "account";
  mapping?: CsvMapping;
  flip?: boolean;
};

export type TargetRef = { type: "card" | "account"; id: number; name: string; last4: string };
export type GroupResult = {
  file: string;
  group: string;
  ok: boolean;
  error?: string;
  status: "ready" | "needs_target" | "needs_mapping" | "imported" | "error";
  format?: string;
  format_name?: string;
  kind?: "card" | "account" | "unknown";
  institution?: string;
  last4?: string;
  account_type?: string;
  rows?: number;
  from?: string;
  to?: string;
  new?: number;
  duplicates?: number;
  skipped?: number;
  reasons?: string[];
  /** the card / account the rows go to; null when none matches */
  target?: TargetRef | null;
  /** true when the target was (or, in a dry run, would be) created */
  created?: boolean;
  /** what to create when nothing matches */
  suggested?: CreateTarget | null;
  headers?: string[];
  mapping?: CsvMapping | null;
  flipped?: boolean;
  preview?: { date: string; description: string; amount: number; category: string; kind: string }[];
};

const posInt = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : undefined);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Validate the request body (or the fields of a multipart form). */
export function parseUploadItems(raw: unknown): UploadItem[] {
  if (!Array.isArray(raw) || !raw.length) throw new TxnBadRequest("files must be a non-empty array of {name, content}.");
  if (raw.length > MAX_FILES_PER_REQUEST) throw new TxnBadRequest(`At most ${MAX_FILES_PER_REQUEST} files per request.`);
  return raw.map((x, i) => {
    const o = (x ?? {}) as Record<string, unknown>;
    if (typeof o.content !== "string" || !o.content) throw new TxnBadRequest(`File ${i + 1}: content (the text of the file) is required.`);
    const item: UploadItem = { name: text(o.name, 120) || `file-${i + 1}.csv`, content: o.content };
    if (typeof o.group === "string") item.group = o.group.slice(0, 20);
    for (const k of ["card_id", "account_id"] as const) {
      if (o[k] === undefined || o[k] === null || o[k] === "") continue;
      const n = posInt(typeof o[k] === "string" ? Number(o[k]) : o[k]);
      if (n === undefined) throw new TxnBadRequest(`File ${i + 1}: ${k} must be an id.`);
      item[k] = n;
    }
    if (item.card_id && item.account_id) throw new TxnBadRequest(`File ${i + 1}: give card_id or account_id, not both.`);
    if (o.kind === "card" || o.kind === "account") item.kind = o.kind;
    if (o.flip === true) item.flip = true;
    if (o.create && typeof o.create === "object") {
      const c = o.create as Record<string, unknown>;
      item.create = { bank: text(c.bank, 80), name: text(c.name, 80), type: text(c.type, 20), last4: text(c.last4, 4) };
    }
    if (o.mapping && typeof o.mapping === "object") {
      const m = o.mapping as Record<string, unknown>;
      const col = (k: string) => (typeof m[k] === "number" && Number.isInteger(m[k]) && (m[k] as number) >= -1 && (m[k] as number) < 100 ? (m[k] as number) : -1);
      item.mapping = { date: col("date"), description: col("description"), amount: col("amount"), debit: col("debit"), credit: col("credit") };
      if (item.mapping.date < 0 || item.mapping.description < 0 || (item.mapping.amount < 0 && item.mapping.debit < 0 && item.mapping.credit < 0)) {
        throw new TxnBadRequest(`File ${i + 1}: mapping needs date, description and an amount (or debit/credit) column.`);
      }
    }
    return item;
  });
}

export async function createCustomCard(email: string, c: CreateTarget): Promise<number> {
  await initDb();
  const db = getDb();
  if (!c.name) throw new ValidationError("A name is required to create the card.");
  const n = Number(((await db.execute({ sql: "SELECT COUNT(*) n FROM user_cards WHERE user_email=?", args: [email] })).rows[0] as unknown as { n: number }).n);
  if (n >= MAX_CARDS) throw new ValidationError(`A wallet can hold ${MAX_CARDS} cards.`);
  const f = parseUserCardFields({ last4: c.last4 ?? "", custom_name: c.name, custom_bank: c.bank }, true);
  const cols = Object.keys(f);
  const r = await db.execute({ sql: `INSERT INTO user_cards (user_email, ${cols.join(",")}) VALUES (?,${cols.map(() => "?").join(",")})`, args: [email, ...Object.values(f)] });
  return Number(r.lastInsertRowid);
}

type Wallet = { cards: WalletCard[]; accounts: BankAccount[] };
const cardRef = (c: WalletCard): TargetRef => ({ type: "card", id: c.id, name: c.display_name, last4: c.last4 });
const accountRef = (a: BankAccount): TargetRef => ({ type: "account", id: a.id, name: `${a.bank} ${a.name}`, last4: a.last4 });

/** The one card / account with these last four digits (the institution breaks a tie). Never guesses without them. */
export function matchTarget(w: Wallet, g: Pick<ParsedGroup, "kind" | "last4" | "institution">): TargetRef | null {
  if (!g.last4) return null;
  const inst = g.institution.toLowerCase();
  const pick = <T extends { last4: string; bank: string }>(list: T[]) => {
    let hit = list.filter((x) => x.last4 === g.last4);
    if (hit.length > 1 && inst) hit = hit.filter((x) => x.bank.toLowerCase().includes(inst));
    return hit.length === 1 ? hit[0] : null;
  };
  const card = g.kind !== "account" ? pick(w.cards) : null;
  const account = g.kind !== "card" ? pick(w.accounts) : null;
  if (card && !account) return cardRef(card);
  if (account && !card) return accountRef(account);
  return null;
}

function suggest(g: ParsedGroup): CreateTarget | null {
  if (g.kind === "unknown") return null;
  const bank = g.institution;
  const tail = g.last4 ? ` ${g.last4}` : "";
  return g.kind === "account"
    ? { bank: bank || "My bank", name: `${g.accountType === "cd" ? "CD" : g.accountType === "savings" ? "Savings" : "Checking"}${tail}`, type: g.accountType, last4: g.last4 }
    : { bank, name: `${bank ? `${bank} ` : ""}card${tail}`, last4: g.last4 };
}

export type UploadResult = { dry_run: boolean; results: GroupResult[]; card_ids: number[]; account_ids: number[] };

export async function runUpload(email: string, items: UploadItem[], opts: { dryRun: boolean; createMissing?: boolean }): Promise<UploadResult> {
  const results: GroupResult[] = [];
  const cardIds = new Set<number>();
  const accountIds = new Set<number>();
  for (const item of items) {
    const kindOpt = item.card_id ? "card" : item.account_id ? "account" : item.kind;
    const d = detectFile(item.name, item.content, { kind: kindOpt, mapping: item.mapping, flip: item.flip });
    if (!d.ok) {
      results.push({ file: item.name, group: item.group ?? "0", ok: false, status: "error", error: d.error });
      continue;
    }
    for (const g of d.groups) {
      if (item.group !== undefined && g.key !== item.group) continue;
      // re-read per group: an earlier file in this request may have created the card / account
      const wallet: Wallet = { cards: await listWalletCards(email), accounts: await listAccounts(email) };
      const range = dateRange(g.rows);
      const out: GroupResult = {
        file: item.name, group: g.key, ok: true, status: "needs_target",
        format: g.format, format_name: g.formatName, kind: g.kind, institution: g.institution, last4: g.last4, account_type: g.accountType,
        rows: g.rows.length, from: range?.from ?? "", to: range?.to ?? "", skipped: g.skipped, reasons: g.reasons,
        target: null, created: false, suggested: suggest(g), headers: g.headers, mapping: g.mapping, flipped: g.flipped,
        preview: g.rows.slice(0, 8).map((r) => ({ date: r.date, description: redactAccountNumbers(r.description), amount: r.amount, category: r.category, kind: r.kind })),
      };
      results.push(out);
      try {
        if (!g.rows.length) throw new ValidationError(`No usable rows${g.reasons.length ? ` (${g.reasons.join(", ")})` : ""}.`);
        let target: TargetRef | null;
        if (item.card_id) {
          const c = wallet.cards.find((x) => x.id === item.card_id);
          if (!c) throw new ValidationError("Card not found.");
          target = cardRef(c);
        } else if (item.account_id) {
          const a = wallet.accounts.find((x) => x.id === item.account_id);
          if (!a) throw new ValidationError("Account not found.");
          target = accountRef(a);
        } else target = matchTarget(wallet, g); // also with `create`: never a second record for the same last four
        if (target && g.kind !== "unknown" && target.type !== g.kind) {
          throw new ValidationError(`This is a ${g.kind === "card" ? "credit card" : "bank account"} file. Choose ${g.kind === "card" ? "a card" : "a bank account"}.`);
        }
        const create = !target ? item.create ?? (opts.createMissing ? suggest(g) : null) : null;
        const type = target?.type ?? (create && g.kind !== "unknown" ? g.kind : null);
        out.target = target;
        if (!type) continue; // needs_target
        out.kind = type;
        if (!opts.dryRun && g.needsMapping) {
          out.status = "needs_mapping";
          continue;
        }
        if (create) {
          out.created = true;
          out.suggested = create;
          if (!opts.dryRun) {
            const id = type === "card"
              ? await createCustomCard(email, create)
              : await createAccount(email, { bank: create.bank, name: create.name, type: create.type || g.accountType, last4: create.last4 ?? "" });
            target = { type, id, name: create.name, last4: create.last4 ?? "" };
            out.target = target;
          }
        }
        out.status = opts.dryRun ? "ready" : "imported";
        if (!target) {
          out.new = g.rows.length;
          out.duplicates = 0;
          continue;
        }
        if (target.type === "card") {
          const r = await importRows(
            email,
            g.rows.map((x) => ({ posted_on: x.date, merchant: x.description, amount: x.amount, category_hint: x.category, excluded: x.excluded, external_id: x.external_id })),
            { defaultCardId: target.id, ignoreCardField: true, dryRun: opts.dryRun, maxRows: MAX_UPLOAD_ROWS },
          );
          out.new = r.added;
          out.duplicates = r.skipped;
          cardIds.add(target.id);
        } else {
          const source = g.format === "ofx" ? "ofx" : g.format === "qif" ? "qif" : "csv";
          const rows = g.rows.map((x) => ({ date: x.date, description: x.description, amount: x.amount, category: x.category, kind: x.kind, balance_after: x.balance_after ?? null, external_id: x.external_id }));
          const r = await insertAccountTransactions(email, target.id, rows, { source, dryRun: opts.dryRun, maxRows: Math.min(MAX_UPLOAD_ROWS, MAX_ACCOUNT_TXNS_PER_USER) });
          if (!r) throw new ValidationError("Account not found.");
          out.new = r.added;
          out.duplicates = r.skipped;
          accountIds.add(target.id);
          const a = wallet.accounts.find((x) => x.id === target!.id);
          if (!opts.dryRun && g.balance && (!a?.balance_as_of || a.balance_as_of < g.balance.as_of)) {
            await updateAccount(email, target.id, { balance: g.balance.amount, balance_as_of: g.balance.as_of });
          }
        }
      } catch (e) {
        if (!(e instanceof ValidationError) && !(e instanceof TxnBadRequest)) throw e;
        out.ok = false;
        out.status = "error";
        out.error = e.message;
      }
    }
  }
  return { dry_run: opts.dryRun, results, card_ids: [...cardIds], account_ids: [...accountIds] };
}
