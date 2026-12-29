// Admin moderation of the shared grocery data: stores, items, their prices, comments and the
// corrections log. Same conventions as admin-server.ts: an explicit libsql client (defaults to
// the app DB), parameterised SQL, and no auth here (the route calls requireAdmin() first and
// writes the audit row).
import type { Client } from "@libsql/client";
import { adminDb, boundInt, type Fail, type Result } from "./admin-server";

export const CONTENT_LISTS = ["stores", "items", "prices", "comments", "corrections"] as const;
export type ContentList = (typeof CONTENT_LISTS)[number];
export const CONTENT_DELETES = ["store", "item", "comment"] as const;
export type ContentDelete = (typeof CONTENT_DELETES)[number];

type Row = Record<string, unknown>;
const num = (v: unknown): number => Number(v) || 0;
const str = (v: unknown): string => String(v ?? "");
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/** A positive integer id from a query/body value, or null. */
export function posId(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,12}$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

function where(parts: string[]): string {
  return parts.length ? `WHERE ${parts.join(" AND ")}` : "";
}

/** Case-insensitive "contains" over several columns (escaped LIKE). */
function textFilter(q: string, cols: string[], parts: string[], args: (string | number)[]) {
  const needle = q.trim().toLowerCase().slice(0, 100);
  if (!needle) return;
  parts.push(`(${cols.map((c) => `lower(COALESCE(${c},'')) LIKE ? ESCAPE '\\'`).join(" OR ")})`);
  for (let i = 0; i < cols.length; i++) args.push(`%${likeEscape(needle)}%`);
}

export type ContentListOpts = { q?: string; store_id?: unknown; item_id?: unknown; limit?: unknown; offset?: unknown };
export type ContentListResult = { kind: ContentList; rows: Row[]; total: number };

/** List one kind of content, newest or alphabetical as suited, with a total for the same filter. */
export async function listContent(kindIn: unknown, opts: ContentListOpts, db?: Client): Promise<Result<ContentListResult>> {
  if (typeof kindIn !== "string" || !(CONTENT_LISTS as readonly string[]).includes(kindIn)) return fail(400, "kind must be one of: " + CONTENT_LISTS.join(", "));
  const kind = kindIn as ContentList;
  const c = db ?? (await adminDb());
  const limit = boundInt(opts.limit, 100, 1, 200);
  const offset = boundInt(opts.offset, 0, 0, 1_000_000);
  const parts: string[] = [];
  const args: (string | number)[] = [];
  let select = "";
  let from = "";
  let order = "";

  if (kind === "stores") {
    select = `s.id, s.name, s.city, s.address, s.is_online, s.created_at,
      (SELECT COUNT(*) FROM prices p WHERE p.store_id=s.id) AS price_count,
      (SELECT COUNT(*) FROM comments k WHERE k.store_id=s.id) AS comment_count`;
    from = "stores s";
    textFilter(opts.q ?? "", ["s.name", "s.city", "s.address"], parts, args);
    order = "s.name COLLATE NOCASE, s.id";
  } else if (kind === "items") {
    select = `i.id, i.name_en, i.name_bn, i.category, i.base_unit,
      (SELECT COUNT(*) FROM prices p WHERE p.item_id=i.id) AS price_count,
      (SELECT COUNT(*) FROM comments k WHERE k.item_id=i.id) AS comment_count`;
    from = "items i";
    textFilter(opts.q ?? "", ["i.name_en", "i.name_bn", "i.category"], parts, args);
    order = "i.name_en COLLATE NOCASE, i.id";
  } else if (kind === "prices") {
    select = `p.id, p.item_id, p.store_id, p.price, p.unit, p.source, p.updated_at, p.note, s.name AS store_name, i.name_en AS item_name`;
    from = "prices p JOIN stores s ON s.id=p.store_id JOIN items i ON i.id=p.item_id";
    const sid = posId(opts.store_id);
    const iid = posId(opts.item_id);
    if (sid) {
      parts.push("p.store_id=?");
      args.push(sid);
    }
    if (iid) {
      parts.push("p.item_id=?");
      args.push(iid);
    }
    order = "p.updated_at DESC, p.id DESC";
  } else if (kind === "comments") {
    select = `k.id, k.text, k.tag, k.author_name, k.store_id, k.item_id, k.created_at, s.name AS store_name, i.name_en AS item_name`;
    from = "comments k LEFT JOIN stores s ON s.id=k.store_id LEFT JOIN items i ON i.id=k.item_id";
    textFilter(opts.q ?? "", ["k.text", "k.author_name"], parts, args);
    order = "k.id DESC";
  } else {
    // corrections: read-only log of price corrections
    select = `k.id, k.price_id, k.item_id, k.store_id, k.old_price, k.new_price, k.comment, k.status, k.author_name, k.created_at,
      s.name AS store_name, i.name_en AS item_name`;
    from = "corrections k LEFT JOIN stores s ON s.id=k.store_id LEFT JOIN items i ON i.id=k.item_id";
    textFilter(opts.q ?? "", ["k.comment", "k.author_name", "i.name_en", "s.name"], parts, args);
    order = "k.id DESC";
  }

  const w = where(parts);
  const [list, count] = await Promise.all([
    c.execute({ sql: `SELECT ${select} FROM ${from} ${w} ORDER BY ${order} LIMIT ? OFFSET ?`, args: [...args, limit, offset] }),
    c.execute({ sql: `SELECT COUNT(*) AS n FROM ${from} ${w}`, args }),
  ]);
  return { ok: true, kind, rows: list.rows as unknown as Row[], total: num((count.rows[0] as unknown as Row).n) };
}

export type ContentDeleteResult = {
  kind: ContentDelete;
  id: number;
  name: string;
  removed: { prices: number; comments: number; correctionsDetached: number };
};

/**
 * Delete a store, an item or a single comment. Store and item deletes remove their prices
 * and comments in the same batch (one transaction). The corrections log is kept: rows that
 * pointed at a deleted store, item or price are detached (their id set to NULL), not removed.
 */
export async function deleteContent(kindIn: unknown, idIn: unknown, db?: Client): Promise<Result<ContentDeleteResult>> {
  if (typeof kindIn !== "string" || !(CONTENT_DELETES as readonly string[]).includes(kindIn)) return fail(400, "kind must be one of: " + CONTENT_DELETES.join(", "));
  const kind = kindIn as ContentDelete;
  const id = posId(idIn);
  if (!id) return fail(400, "valid id required");
  const c = db ?? (await adminDb());

  if (kind === "comment") {
    const cur = (await c.execute({ sql: "SELECT id, author_name FROM comments WHERE id=? LIMIT 1", args: [id] })).rows[0] as unknown as Row | undefined;
    if (!cur) return fail(404, "Comment not found.");
    const r = await c.execute({ sql: "DELETE FROM comments WHERE id=?", args: [id] });
    return { ok: true, kind, id, name: `by ${str(cur.author_name) || "unknown"}`, removed: { prices: 0, comments: r.rowsAffected, correctionsDetached: 0 } };
  }

  if (kind === "store") {
    const cur = (await c.execute({ sql: "SELECT id, name, city FROM stores WHERE id=? LIMIT 1", args: [id] })).rows[0] as unknown as Row | undefined;
    if (!cur) return fail(404, "Store not found.");
    const res = await c.batch(
      [
        { sql: "UPDATE corrections SET price_id=NULL WHERE price_id IN (SELECT id FROM prices WHERE store_id=?)", args: [id] },
        { sql: "UPDATE corrections SET store_id=NULL, price_id=NULL WHERE store_id=?", args: [id] },
        { sql: "DELETE FROM comments WHERE store_id=?", args: [id] },
        { sql: "DELETE FROM prices WHERE store_id=?", args: [id] },
        { sql: "DELETE FROM stores WHERE id=?", args: [id] },
      ],
      "write"
    );
    if (res[4].rowsAffected === 0) return fail(409, "The store was already removed. Reload the list.");
    return {
      ok: true,
      kind,
      id,
      name: `${str(cur.name)}${str(cur.city) ? ` (${str(cur.city)})` : ""}`,
      removed: { prices: res[3].rowsAffected, comments: res[2].rowsAffected, correctionsDetached: res[1].rowsAffected },
    };
  }

  // item
  const cur = (await c.execute({ sql: "SELECT id, name_en FROM items WHERE id=? LIMIT 1", args: [id] })).rows[0] as unknown as Row | undefined;
  if (!cur) return fail(404, "Item not found.");
  const res = await c.batch(
    [
      { sql: "UPDATE corrections SET price_id=NULL WHERE price_id IN (SELECT id FROM prices WHERE item_id=?)", args: [id] },
      { sql: "UPDATE corrections SET item_id=NULL, price_id=NULL WHERE item_id=?", args: [id] },
      { sql: "DELETE FROM comments WHERE item_id=?", args: [id] },
      { sql: "DELETE FROM prices WHERE item_id=?", args: [id] },
      { sql: "DELETE FROM items WHERE id=?", args: [id] },
    ],
    "write"
  );
  if (res[4].rowsAffected === 0) return fail(409, "The item was already removed. Reload the list.");
  return {
    ok: true,
    kind,
    id,
    name: str(cur.name_en),
    removed: { prices: res[3].rowsAffected, comments: res[2].rowsAffected, correctionsDetached: res[1].rowsAffected },
  };
}
