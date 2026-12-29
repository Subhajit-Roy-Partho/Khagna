// Server side of investments: schema, validation and owner-scoped queries. Every query filters by user_email.
import { getDb, initDb } from "./db";
import { TxnBadRequest } from "./txn-store";
import { FLOW_TYPES, FREQUENCIES, INVEST_KINDS, isIsoDate, planDates, type Flow, type Holding, type Plan } from "./investments";

const MAX = { holdings: 200, flows: 5000, plans: 200 };
const bad = (m: string, status = 400): never => { throw new TxnBadRequest(m, status); };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "");
function money(v: unknown, what: string, min = 0.01): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < min || n > 1e11) bad(`${what} must be a number from ${min} to 100,000,000,000.`);
  return Math.round(n * 100) / 100;
}
function date(v: unknown, what: string): string {
  if (!isIsoDate(v) || v < "1950-01-01" || v > "2100-12-31") bad(`${what} must be a real date (YYYY-MM-DD).`);
  return v as string;
}
function pick<T extends string>(v: unknown, list: readonly T[], what: string): T {
  if (!list.includes(v as T)) bad(`Unknown ${what}.`);
  return v as T;
}
/** Latest calendar day anywhere on Earth: a flow is money that has moved, so it cannot be later than this. */
const latestToday = () => new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10);

type Row = Record<string, unknown>;
const toHolding = (r: Row): Holding => ({ id: Number(r.id), name: String(r.name), kind: r.kind as Holding["kind"], account: String(r.account ?? ""), symbol: String(r.symbol ?? ""), value: r.value === null ? null : Number(r.value), value_as_of: String(r.value_as_of ?? "") });
const toFlow = (r: Row): Flow => ({ id: Number(r.id), investment_id: Number(r.investment_id), date: String(r.date), type: r.type as Flow["type"], amount: Number(r.amount), note: String(r.note ?? ""), plan_id: r.plan_id === null ? null : Number(r.plan_id), plan_date: String(r.plan_date ?? "") });
const toPlan = (r: Row): Plan => ({ id: Number(r.id), investment_id: Number(r.investment_id), amount: Number(r.amount), frequency: r.frequency as Plan["frequency"], start_date: String(r.start_date), end_date: String(r.end_date ?? ""), active: Number(r.active) === 1 });

async function rows(sql: string, args: (string | number)[]): Promise<Row[]> {
  await initDb();
  return (await getDb().execute({ sql, args })).rows as unknown as Row[];
}

export async function listAll(email: string) {
  const [h, f, p] = [
    await rows("SELECT * FROM investments WHERE user_email=? ORDER BY name COLLATE NOCASE, id", [email]),
    await rows("SELECT * FROM investment_flows WHERE user_email=? ORDER BY date DESC, id DESC", [email]),
    await rows("SELECT * FROM investment_plans WHERE user_email=? ORDER BY start_date, id", [email]),
  ];
  return { holdings: h.map(toHolding), flows: f.map(toFlow), plans: p.map(toPlan) };
}

async function owned(table: "investments" | "investment_flows" | "investment_plans", email: string, id: number): Promise<Row> {
  const r = (await rows(`SELECT * FROM ${table} WHERE id=? AND user_email=?`, [id, email]))[0];
  if (!r) bad("Not found.", 404);
  return r;
}
async function room(table: "investments" | "investment_flows" | "investment_plans", email: string, max: number) {
  const n = Number((await rows(`SELECT COUNT(*) AS n FROM ${table} WHERE user_email=?`, [email]))[0].n);
  if (n >= max) bad(`Limit of ${max} reached.`, 409);
}

function holdingFields(body: Row, current?: Holding) {
  const b: Row = { ...current, ...body };
  const name = text(b.name, 80);
  if (!name) bad("Name is required.");
  const value = b.value === null || b.value === undefined || b.value === "" ? null : money(b.value, "Value", 0);
  // a new value without a date is dated today; no value means no date
  const retyped = "value" in body && !body.value_as_of && value !== current?.value;
  const asOf = value === null ? "" : retyped ? new Date().toISOString().slice(0, 10) : date(b.value_as_of || new Date().toISOString().slice(0, 10), "Value date");
  if (asOf > latestToday()) bad("The value date cannot be in the future.");
  return [name, pick(b.kind, INVEST_KINDS, "investment type"), text(b.account, 60), text(b.symbol, 20).toUpperCase(), value, asOf] as const;
}

export async function createHolding(email: string, body: Row): Promise<number> {
  await room("investments", email, MAX.holdings);
  const [name, kind, account, symbol, value, asOf] = holdingFields(body);
  const r = await getDb().execute({ sql: "INSERT INTO investments (user_email,name,kind,account,symbol,value,value_as_of) VALUES (?,?,?,?,?,?,?)", args: [email, name, kind, account, symbol, value, asOf] });
  return Number(r.lastInsertRowid);
}
export async function updateHolding(email: string, id: number, body: Row) {
  const cur = toHolding(await owned("investments", email, id));
  await getDb().execute({ sql: "UPDATE investments SET name=?,kind=?,account=?,symbol=?,value=?,value_as_of=? WHERE id=? AND user_email=?", args: [...holdingFields(body, cur), id, email] });
}
export async function deleteHolding(email: string, id: number) {
  await owned("investments", email, id);
  await getDb().batch([
    { sql: "DELETE FROM investment_flows WHERE investment_id=? AND user_email=?", args: [id, email] },
    { sql: "DELETE FROM investment_plans WHERE investment_id=? AND user_email=?", args: [id, email] },
    { sql: "DELETE FROM investments WHERE id=? AND user_email=?", args: [id, email] },
  ], "write");
}

export async function createFlow(email: string, holdingId: number, body: Row): Promise<number> {
  await owned("investments", email, holdingId);
  await room("investment_flows", email, MAX.flows);
  const type = pick(body.type, FLOW_TYPES, "transaction type");
  const day = date(body.date, "Date");
  if (day > latestToday()) bad("The date cannot be in the future. Use a recurring plan for upcoming money.");
  let planId: number | null = null, planDate = "";
  if (body.plan_id !== undefined && body.plan_id !== null) {
    const plan = toPlan(await owned("investment_plans", email, Number(body.plan_id)));
    planDate = date(body.plan_date, "Plan date");
    if (plan.investment_id !== holdingId || type !== "buy" || !planDates(plan, planDate, planDate).length) bad("That is not a scheduled date of this plan.");
    planId = plan.id;
  }
  try {
    const r = await getDb().execute({ sql: "INSERT INTO investment_flows (user_email,investment_id,date,type,amount,note,plan_id,plan_date) VALUES (?,?,?,?,?,?,?,?)", args: [email, holdingId, day, type, money(body.amount, "Amount"), text(body.note, 200), planId, planDate] });
    return Number(r.lastInsertRowid);
  } catch (e) {
    if (/unique/i.test(String((e as Error).message))) return bad("That scheduled date is already recorded.", 409);
    throw e;
  }
}
export async function deleteFlow(email: string, id: number) {
  await owned("investment_flows", email, id);
  await getDb().execute({ sql: "DELETE FROM investment_flows WHERE id=? AND user_email=?", args: [id, email] });
}

function planFields(body: Row, cur?: Plan) {
  const b: Row = { active: true, ...cur, ...body };
  const start = date(b.start_date, "Start date");
  const end = b.end_date ? date(b.end_date, "End date") : "";
  if (end && end < start) bad("The end date is before the start date.");
  return [money(b.amount, "Amount"), pick(b.frequency, FREQUENCIES, "frequency"), start, end, b.active === false || b.active === 0 ? 0 : 1] as const;
}
export async function createPlan(email: string, holdingId: number, body: Row): Promise<number> {
  await owned("investments", email, holdingId);
  await room("investment_plans", email, MAX.plans);
  const r = await getDb().execute({ sql: "INSERT INTO investment_plans (user_email,investment_id,amount,frequency,start_date,end_date,active) VALUES (?,?,?,?,?,?,?)", args: [email, holdingId, ...planFields(body)] });
  return Number(r.lastInsertRowid);
}
export async function updatePlan(email: string, id: number, body: Row) {
  const cur = toPlan(await owned("investment_plans", email, id));
  await getDb().execute({ sql: "UPDATE investment_plans SET amount=?,frequency=?,start_date=?,end_date=?,active=? WHERE id=? AND user_email=?", args: [...planFields(body, cur), id, email] });
}
export async function deletePlan(email: string, id: number) {
  await owned("investment_plans", email, id);
  // recorded money stays; it only loses its link to the plan
  await getDb().batch([
    { sql: "UPDATE investment_flows SET plan_id=NULL, plan_date='' WHERE plan_id=? AND user_email=?", args: [id, email] },
    { sql: "DELETE FROM investment_plans WHERE id=? AND user_email=?", args: [id, email] },
  ], "write");
}
