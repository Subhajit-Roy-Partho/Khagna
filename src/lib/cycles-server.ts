// Server side of bonus-category cycles (docs/24): the shared calendar (card_cycles), the
// holder's pick history (user_choice_history) and quarter activation marks
// (user_cycle_activations). Every per-user function is scoped by the signed-in email.
import { getDb, initDb } from "./db";
import { CATEGORIES } from "./card-match";
import type { CategoryId } from "./card-match";
import { getCardOptions, type ChoiceSlot } from "./card-options";
import {
  type CardCycle,
  type ChoiceHistoryEntry,
  type CycleCategory,
  type PeriodKind,
  periodBounds,
  periodLabel,
  periodOf,
  validPeriod,
} from "./cycles";
import { ValidationError, dateStr, num, oneOf, str } from "./wallet-validate";

type Row = Record<string, unknown>;
const rowsOf = <T,>(res: { rows: unknown[] }): T[] => res.rows as unknown as T[];
const CATEGORY_IDS = CATEGORIES.map((c) => c.id) as readonly CategoryId[];

function parseCategories(raw: unknown): CycleCategory[] {
  try {
    const v = JSON.parse(String(raw ?? "[]"));
    if (!Array.isArray(v)) return [];
    return v
      .filter((x) => x && typeof x === "object" && typeof x.label === "string")
      .map((x) => ({
        label: String(x.label),
        category: (CATEGORY_IDS as readonly string[]).includes(x.category) ? (x.category as CategoryId) : "other",
        place: String(x.place || "any"),
        ...(x.notes ? { notes: String(x.notes) } : {}),
      }));
  } catch {
    return [];
  }
}

export function toCycle(r: Row): CardCycle {
  return {
    id: Number(r.id),
    card_id: Number(r.card_id),
    slot_key: String(r.slot_key || "rotating"),
    period_kind: (String(r.period_kind) === "month" ? "month" : "quarter") as PeriodKind,
    year: Number(r.year),
    period: Number(r.period),
    starts_on: String(r.starts_on),
    ends_on: String(r.ends_on),
    rate: Number(r.rate ?? 0),
    reward_type: String(r.reward_type || "cashback"),
    cap: String(r.cap ?? ""),
    activation_required: Number(r.activation_required ?? 0) ? 1 : 0,
    activate_by: String(r.activate_by ?? ""),
    categories: parseCategories(r.categories),
    status: String(r.status) === "announced" ? "announced" : "confirmed",
    confidence: String(r.confidence ?? ""),
    source_url: String(r.source_url ?? ""),
    source_quote: String(r.source_quote ?? ""),
    updated_at: String(r.updated_at ?? ""),
  };
}

/** All cycles of the given catalog cards (or every card), oldest first. */
export async function listCycles(cardIds?: number[]): Promise<CardCycle[]> {
  await initDb();
  const db = getDb();
  if (cardIds && !cardIds.length) return [];
  const sql = cardIds
    ? `SELECT * FROM card_cycles WHERE card_id IN (${cardIds.map(() => "?").join(",")}) ORDER BY starts_on`
    : "SELECT * FROM card_cycles ORDER BY starts_on";
  return rowsOf<Row>(await db.execute({ sql, args: cardIds ?? [] })).map(toCycle);
}

export async function getCycle(id: number): Promise<CardCycle | null> {
  await initDb();
  const r = (await getDb().execute({ sql: "SELECT * FROM card_cycles WHERE id=? LIMIT 1", args: [id] })).rows[0];
  return r ? toCycle(r as unknown as Row) : null;
}

export function groupByCard(cycles: CardCycle[]): Map<number, CardCycle[]> {
  const m = new Map<number, CardCycle[]>();
  for (const c of cycles) {
    const l = m.get(c.card_id);
    if (l) l.push(c);
    else m.set(c.card_id, [c]);
  }
  return m;
}

// ---------------------------------------------------------------------------
// Admin write path
// ---------------------------------------------------------------------------

export type CycleInput = {
  card_id: number;
  slot_key: string;
  period_kind: PeriodKind;
  year: number;
  period: number;
  starts_on: string;
  ends_on: string;
  rate: number;
  reward_type: "cashback" | "points" | "miles";
  cap: string;
  activation_required: number;
  activate_by: string;
  categories: CycleCategory[];
  status: "announced" | "confirmed";
  confidence: string;
  source_url: string;
  source_quote: string;
};

export function parseCycleInput(b: Record<string, unknown>): CycleInput {
  const kind = oneOf(b.period_kind ?? "quarter", ["quarter", "month"] as const, "Period kind");
  const year = Math.round(num(b.year, "Year", 2015, 2100));
  const period = Math.round(num(b.period, kind === "quarter" ? "Quarter" : "Month", 1, kind === "quarter" ? 4 : 12));
  if (!validPeriod(kind, period)) throw new ValidationError("Period out of range.");
  const bounds = periodBounds(kind, year, period);
  const starts = dateStr(b.starts_on, "Starts on") || bounds.starts;
  const ends = dateStr(b.ends_on, "Ends on") || bounds.ends;
  if (ends < starts) throw new ValidationError("Ends on must not be before Starts on.");
  const rawCats = Array.isArray(b.categories) ? b.categories : [];
  if (!rawCats.length) throw new ValidationError("Add at least one category.");
  if (rawCats.length > 12) throw new ValidationError("At most 12 categories per cycle.");
  const categories: CycleCategory[] = rawCats.map((x) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const label = str(o.label, 120);
    if (!label) throw new ValidationError("Every category needs a label.");
    const category = oneOf(o.category ?? "other", CATEGORY_IDS, "Category");
    const place = str(o.place, 40).toLowerCase() || "any";
    const notes = str(o.notes, 200);
    return { label, category, place, ...(notes ? { notes } : {}) };
  });
  const url = str(b.source_url, 300);
  if (url && !/^https:\/\/\S+$/.test(url)) throw new ValidationError("Source URL must start with https://");
  return {
    card_id: Math.round(num(b.card_id, "Card", 1, 1e9)),
    slot_key: str(b.slot_key, 40) || "rotating",
    period_kind: kind,
    year,
    period,
    starts_on: starts,
    ends_on: ends,
    rate: num(b.rate ?? 5, "Rate", 0, 100),
    reward_type: oneOf(b.reward_type ?? "cashback", ["cashback", "points", "miles"] as const, "Reward type"),
    cap: str(b.cap, 200),
    activation_required: b.activation_required ? 1 : 0,
    activate_by: dateStr(b.activate_by, "Activate by"),
    categories,
    status: oneOf(b.status ?? "confirmed", ["announced", "confirmed"] as const, "Status"),
    confidence: str(b.confidence, 20),
    source_url: url,
    source_quote: str(b.source_quote, 300),
  };
}

const COLS = "card_id, slot_key, period_kind, year, period, starts_on, ends_on, rate, reward_type, cap, activation_required, activate_by, categories, status, confidence, source_url, source_quote";

function cycleArgs(i: CycleInput): (string | number)[] {
  return [i.card_id, i.slot_key, i.period_kind, i.year, i.period, i.starts_on, i.ends_on, i.rate, i.reward_type, i.cap, i.activation_required, i.activate_by, JSON.stringify(i.categories), i.status, i.confidence, i.source_url, i.source_quote];
}

/** Admin create. A second cycle for the same card / slot / period is a 409-style ValidationError (edit it instead). */
export async function createCycle(i: CycleInput, actorHash: string): Promise<number> {
  await initDb();
  const db = getDb();
  const card = (await db.execute({ sql: "SELECT id FROM cards WHERE id=? LIMIT 1", args: [i.card_id] })).rows[0];
  if (!card) throw new ValidationError("That card does not exist.");
  const dup = (await db.execute({ sql: "SELECT id FROM card_cycles WHERE card_id=? AND slot_key=? AND year=? AND period=? LIMIT 1", args: [i.card_id, i.slot_key, i.year, i.period] })).rows[0];
  if (dup) throw new ValidationError(`${periodLabel(i.period_kind, i.year, i.period)} already exists for this card. Edit it instead.`);
  const r = await db.execute({
    sql: `INSERT INTO card_cycles (${COLS}, created_by) VALUES (${Array(18).fill("?").join(",")})`,
    args: [...cycleArgs(i), actorHash],
  });
  return Number(r.lastInsertRowid);
}

export async function updateCycle(id: number, i: CycleInput): Promise<boolean> {
  await initDb();
  const db = getDb();
  const dup = (await db.execute({ sql: "SELECT id FROM card_cycles WHERE card_id=? AND slot_key=? AND year=? AND period=? AND id<>? LIMIT 1", args: [i.card_id, i.slot_key, i.year, i.period, id] })).rows[0];
  if (dup) throw new ValidationError(`${periodLabel(i.period_kind, i.year, i.period)} already exists for this card.`);
  const r = await db.execute({
    sql: `UPDATE card_cycles SET ${COLS.split(", ").map((c) => `${c}=?`).join(", ")}, updated_at=datetime('now') WHERE id=?`,
    args: [...cycleArgs(i), id],
  });
  return r.rowsAffected > 0;
}

export async function deleteCycle(id: number): Promise<boolean> {
  await initDb();
  const db = getDb();
  await db.execute({ sql: "DELETE FROM user_cycle_activations WHERE cycle_id=?", args: [id] });
  const r = await db.execute({ sql: "DELETE FROM card_cycles WHERE id=?", args: [id] });
  return r.rowsAffected > 0;
}

// ---------------------------------------------------------------------------
// Holder side: pick history + activation marks
// ---------------------------------------------------------------------------


/** Stored history kind. "year" is used only for annual slots (one pick per calendar year, labelled with the year). */
export type HistoryKind = PeriodKind | "year";
export type ChoiceHistoryRow = Omit<ChoiceHistoryEntry, "period_kind"> & { period_kind: HistoryKind };

const SLOT_KIND: Partial<Record<ChoiceSlot["period"], HistoryKind>> = { quarterly: "quarter", monthly: "month", annual: "year" };

/** The period kind a slot's picks are filed under (annual picks are filed under their calendar year). null = not tracked. */
export function slotPeriodKind(slot: Pick<ChoiceSlot, "period">): HistoryKind | null {
  return SLOT_KIND[slot.period] ?? null;
}

/** Remember what the holder picked this period. Clearing the picks removes the entry. */
export async function recordChoice(
  email: string,
  userCardId: number,
  cardId: number | null,
  slot: ChoiceSlot,
  picks: { id: string; label: string }[],
  today: string
): Promise<void> {
  const kind = slotPeriodKind(slot);
  if (!kind) return;
  await initDb();
  const db = getDb();
  const p = kind === "year" ? { year: Number(today.slice(0, 4)), period: 1 } : periodOf(kind, today);
  if (!picks.length) {
    await db.execute({ sql: "DELETE FROM user_choice_history WHERE user_email=? AND user_card_id=? AND slot_key=? AND year=? AND period=?", args: [email, userCardId, slot.key, p.year, p.period] });
    return;
  }
  await db.execute({
    sql: `INSERT INTO user_choice_history (user_email, user_card_id, card_id, slot_key, period_kind, year, period, picks, labels, rate, saved_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,datetime('now'))
          ON CONFLICT(user_card_id, slot_key, year, period) DO UPDATE SET picks=excluded.picks, labels=excluded.labels, rate=excluded.rate, saved_at=datetime('now')`,
    args: [email, userCardId, cardId, slot.key, kind, p.year, p.period, JSON.stringify(picks.map((x) => x.id)), JSON.stringify(picks.map((x) => x.label)), slot.rate],
  });
}

function toHistory(r: Row, annualKeys: Set<string>): ChoiceHistoryRow {
  const arr = (v: unknown): string[] => {
    try {
      const x = JSON.parse(String(v ?? "[]"));
      return Array.isArray(x) ? x.map(String) : [];
    } catch {
      return [];
    }
  };
  const stored = String(r.period_kind);
  // rows saved before annual picks got their own kind were filed as quarter 1: the catalog slot tells them apart
  const kind: HistoryKind = stored === "year" || annualKeys.has(String(r.slot_key)) ? "year" : stored === "month" ? "month" : "quarter";
  const year = Number(r.year);
  return {
    id: Number(r.id),
    user_card_id: Number(r.user_card_id),
    slot_key: String(r.slot_key),
    period_kind: kind,
    year,
    period: Number(r.period),
    label: kind === "year" ? String(year) : periodLabel(kind, year, Number(r.period)),
    picks: arr(r.picks),
    labels: arr(r.labels),
    rate: Number(r.rate ?? 0),
    saved_at: String(r.saved_at ?? ""),
  };
}

/** One wallet card's pick history, newest first. */
export async function listChoiceHistory(email: string, userCardId: number): Promise<ChoiceHistoryRow[]> {
  await initDb();
  const db = getDb();
  const [res, card] = await Promise.all([
    db.execute({
      sql: "SELECT * FROM user_choice_history WHERE user_email=? AND user_card_id=? ORDER BY year DESC, period DESC, slot_key",
      args: [email, userCardId],
    }),
    db.execute({
      sql: "SELECT c.bank, c.name FROM user_cards u JOIN cards c ON c.id=u.card_id WHERE u.id=? AND u.user_email=? LIMIT 1",
      args: [userCardId, email],
    }),
  ]);
  const c = rowsOf<Row>(card)[0];
  const annualKeys = new Set(c ? getCardOptions(String(c.bank), String(c.name)).filter((s) => s.period === "annual").map((s) => s.key) : []);
  return rowsOf<Row>(res).map((r) => toHistory(r, annualKeys));
}

/** cycle ids this user marked activated, keyed `${userCardId}:${cycleId}` -> date. */
export async function activationMap(email: string, userCardIds: number[]): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  if (!userCardIds.length) return m;
  await initDb();
  const res = await getDb().execute({
    sql: `SELECT user_card_id, cycle_id, activated_on FROM user_cycle_activations WHERE user_email=? AND user_card_id IN (${userCardIds.map(() => "?").join(",")})`,
    args: [email, ...userCardIds],
  });
  for (const r of rowsOf<Row>(res)) m.set(`${r.user_card_id}:${r.cycle_id}`, String(r.activated_on));
  return m;
}

export async function setActivation(email: string, userCardId: number, cycleId: number, on: boolean, today: string): Promise<void> {
  await initDb();
  const db = getDb();
  if (on) {
    await db.execute({
      sql: "INSERT INTO user_cycle_activations (user_card_id, cycle_id, user_email, activated_on) VALUES (?,?,?,?) ON CONFLICT(user_card_id, cycle_id) DO UPDATE SET activated_on=excluded.activated_on",
      args: [userCardId, cycleId, email, today],
    });
  } else {
    await db.execute({ sql: "DELETE FROM user_cycle_activations WHERE user_email=? AND user_card_id=? AND cycle_id=?", args: [email, userCardId, cycleId] });
  }
}
