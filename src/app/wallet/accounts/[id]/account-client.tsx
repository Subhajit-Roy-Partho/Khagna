"use client";
import scanAccount from "@/components/accounts/scanAccount";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowLeft, Pencil, Plus, Trash2 } from "lucide-react";
import { ACCOUNT_TYPES, type AccountStatement, type AccountTransaction, type BankAccount } from "@/lib/accounts-types";
import { HOLDER_TYPES } from "@/lib/wallet-types";
import FormSheet, { toPayload, toValues, type Values } from "@/components/accounts/FormSheet";
import { ACCOUNT_FIELDS, ACCOUNT_STATEMENT_FIELDS, TXN_FIELDS, cap } from "@/components/accounts/fields";
import ConfirmDialog from "@/components/wallet/ConfirmDialog";
import { NoticeBar, useNotice } from "@/components/wallet/Notice";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import { api, fmtDate, todayISO, usd } from "@/components/wallet/wallet-utils";

const PAGE = 100;
type Dialog =
  | { kind: "edit" | "txn" }
  | { kind: "statement"; statement: AccountStatement | null }
  | { kind: "delete"; title: string; message: string; url: string; leave?: boolean }
  | null;

export default function AccountClient({ id }: { id: number }) {
  const { status } = useSession();
  if (status === "loading") return <div className="skeleton h-40" aria-busy="true" aria-label="Loading account" />;
  if (status === "unauthenticated") return <SignInPrompt text="Sign in to see this account." />;
  return <AccountView id={id} />;
}

function BackLink() {
  return (
    <Link href="/wallet/accounts" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink">
      <ArrowLeft size={15} aria-hidden /> Bank accounts
    </Link>
  );
}

const iconBtn = "grid h-11 w-11 shrink-0 place-items-center rounded-xl text-ink-mute hover:bg-slate-100 hover:text-ink";

function AccountView({ id }: { id: number }) {
  const router = useRouter();
  const base = `/api/wallet/accounts/${id}`;
  const [account, setAccount] = useState<BankAccount | null>(null);
  const [statements, setStatements] = useState<AccountStatement[]>([]);
  const [txns, setTxns] = useState<AccountTransaction[]>([]);
  const [total, setTotal] = useState(0);
  const [limit, setLimit] = useState(PAGE);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [delError, setDelError] = useState("");
  const { notice, show, clear } = useNotice();

  const fetchAll = useCallback(async () => Promise.all([
    api<{ account: BankAccount }>(base),
    api<{ statements: AccountStatement[] }>(`${base}/statements`),
    api<{ transactions: AccountTransaction[]; total: number }>(`${base}/transactions?limit=${limit}`),
  ]), [base, limit]);
  const apply = useCallback(([a, s, t]: Awaited<ReturnType<typeof fetchAll>>) => {
    if (!a.ok) return setError(a.error);
    setAccount(a.data.account);
    if (s.ok) setStatements(s.data.statements);
    if (t.ok) { setTxns(t.data.transactions); setTotal(t.data.total); }
    setError(!s.ok ? s.error : !t.ok ? t.error : "");
  }, []);
  const load = useCallback(async () => apply(await fetchAll()), [apply, fetchAll]);
  useEffect(() => {
    let off = false;
    (async () => {
      const r = await fetchAll();
      if (!off) apply(r);
    })();
    return () => { off = true; };
  }, [apply, fetchAll]);

  async function send(url: string, method: string, body: unknown, done: string): Promise<string> {
    const r = await api(url, { method, body });
    if (!r.ok) return r.error;
    show("ok", done);
    void load();
    return "";
  }
  function saveStatement(values: Values, old: AccountStatement | null) {
    const body = toPayload(ACCOUNT_STATEMENT_FIELDS, values, !!old);
    if (old) Object.assign(body, { replace: true, source: old.source });
    return send(`${base}/statements`, "POST", body, "Statement saved.");
  }
  function saveTxn(values: Values) {
    const t = toPayload(TXN_FIELDS, values, false);
    const amount = Math.abs(Number(t.amount)) * (t.direction === "in" ? 1 : -1);
    delete t.direction;
    return send(`${base}/transactions`, "POST", { transactions: [{ ...t, amount }], dedupe: false }, "Transaction added.");
  }
  async function remove() {
    if (dialog?.kind !== "delete") return;
    setBusy(true);
    const r = await api(dialog.url, { method: "DELETE" });
    setBusy(false);
    if (!r.ok) return setDelError(r.error);
    if (dialog.leave) return router.replace("/wallet/accounts");
    setDialog(null);
    show("ok", "Deleted.");
    void load();
  }
  const ask = (d: Extract<Dialog, { kind: "delete" }>) => { setDelError(""); setDialog(d); };

  if (!account) {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <BackLink />
        {error ? <p role="alert" className="notice notice-error">{error}</p> : <div className="skeleton h-40" aria-busy="true" />}
      </div>
    );
  }

  const facts: [string, string][] = [
    ["Balance", account.balance === null ? "Not set" : `${usd(account.balance)}${account.balance_as_of ? ` (as of ${fmtDate(account.balance_as_of)})` : ""}`],
    ["APY", account.apy === null ? "Not set" : `${account.apy}%`],
    ["Monthly fee", account.monthly_fee === null ? "Not set" : usd(account.monthly_fee)],
    ["Minimum balance", account.min_balance === null ? "Not set" : usd(account.min_balance)],
    ["Your role", HOLDER_TYPES.find((h) => h.id === account.holder_type)?.label ?? account.holder_type],
    ["Status", cap(account.status)],
  ];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <BackLink />
      <div className="page-header">
        <div className="min-w-0">
          <h1 className="page-title break-words">{account.name}</h1>
          <p className="page-sub">{account.bank} · {ACCOUNT_TYPES.find((t) => t.id === account.type)?.label}{account.last4 ? ` · •••• ${account.last4}` : ""}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialog({ kind: "edit" })}><Pencil size={14} aria-hidden /> Edit</button>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => ask({ kind: "delete", url: base, leave: true, title: `Delete ${account.name}?`, message: "This permanently deletes the account with all of its statements and transactions." })}>
            <Trash2 size={14} aria-hidden /> Delete
          </button>
        </div>
      </div>

      <NoticeBar notice={notice} onClose={clear} />
      {error && <p role="alert" className="notice notice-error">{error}</p>}

      <section className="surface surface-pad">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm sm:grid-cols-3">
          {facts.map(([k, v]) => (
            <div key={k} className="min-w-0"><dt className="eyebrow">{k}</dt><dd className="tnum break-words font-medium text-ink">{v}</dd></div>
          ))}
        </dl>
        {account.notes && <p className="mt-3 break-words text-[13px] text-ink-soft">{account.notes}</p>}
      </section>

      <section aria-labelledby="st-h" className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="st-h" className="section-title">Statements</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialog({ kind: "statement", statement: null })}><Plus size={14} aria-hidden /> Add statement</button>
        </div>
        {statements.length === 0 ? (
          <p className="surface surface-pad text-center text-sm text-ink-mute">No statements yet.</p>
        ) : (
          <ul className="surface divide-y divide-line">
            {statements.map((s) => (
              <li key={s.id} className="flex items-start gap-2 px-3.5 py-2.5">
                <details className="min-w-0 flex-1">
                  <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-3">
                    <span className="text-sm font-semibold text-ink">To {fmtDate(s.period_end)}</span>
                    <span className="tnum text-sm font-semibold text-ink">{s.closing_balance === null ? "" : usd(s.closing_balance)}</span>
                  </summary>
                  <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 pb-1 text-[12.5px] sm:grid-cols-3">
                    {ACCOUNT_STATEMENT_FIELDS.filter((f) => f.key !== "period_end" && s[f.key as keyof AccountStatement] !== null && s[f.key as keyof AccountStatement] !== "").map((f) => (
                      <div key={f.key}><dt className="text-ink-mute">{f.label}</dt><dd className="tnum break-words">{String(s[f.key as keyof AccountStatement])}</dd></div>
                    ))}
                  </dl>
                </details>
                <button type="button" className={iconBtn} aria-label={`Edit statement to ${fmtDate(s.period_end)}`} onClick={() => setDialog({ kind: "statement", statement: s })}><Pencil size={15} aria-hidden /></button>
                <button type="button" className={iconBtn} aria-label={`Delete statement to ${fmtDate(s.period_end)}`} onClick={() => ask({ kind: "delete", url: `${base}/statements?statement_id=${s.id}`, title: "Delete this statement?", message: `The statement ending ${fmtDate(s.period_end)} will be removed. Transactions stay.` })}><Trash2 size={16} aria-hidden /></button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="tx-h" className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="tx-h" className="section-title">Transactions ({total})</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDialog({ kind: "txn" })}><Plus size={14} aria-hidden /> Add</button>
        </div>
        {txns.length === 0 ? (
          <p className="surface surface-pad text-center text-sm text-ink-mute">No transactions yet.</p>
        ) : (
          <ul className="surface divide-y divide-line">
            {txns.map((t) => (
              <li key={t.id} className="flex items-center gap-2 px-3.5 py-2">
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-medium text-ink">{t.description}</p>
                  <p className="text-[12px] text-ink-mute">{fmtDate(t.date)} · {cap(t.category)} · {cap(t.kind)}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className={`tnum text-sm font-semibold ${t.amount > 0 ? "text-brand" : "text-ink"}`}>{t.amount > 0 ? "+" : ""}{usd(t.amount)}</p>
                  {t.balance_after !== null && <p className="tnum text-[11px] text-ink-mute">{usd(t.balance_after)}</p>}
                </div>
                <button type="button" className={iconBtn} aria-label={`Delete ${t.description}`} onClick={() => ask({ kind: "delete", url: `${base}/transactions?txn_id=${t.id}`, title: "Delete this transaction?", message: `${t.description}, ${usd(t.amount)} on ${fmtDate(t.date)}.` })}><Trash2 size={16} aria-hidden /></button>
              </li>
            ))}
          </ul>
        )}
        {total > txns.length && limit < 500 && (
          <button type="button" className="btn btn-secondary" onClick={() => setLimit((n) => Math.min(500, n + PAGE))}>Show more</button>
        )}
      </section>

      {dialog?.kind === "edit" && (
        <FormSheet title="Edit account" extra={scanAccount} fields={ACCOUNT_FIELDS} initial={toValues(ACCOUNT_FIELDS, account)} onClose={() => setDialog(null)}
          onSubmit={(v) => send(base, "PATCH", toPayload(ACCOUNT_FIELDS, v, true), "Account saved.")} />
      )}
      {dialog?.kind === "statement" && (
        <FormSheet
          title={dialog.statement ? "Edit statement" : "Add statement"}
          description={account.name}
          fields={dialog.statement ? ACCOUNT_STATEMENT_FIELDS.map((f) => (f.key === "period_end" ? { ...f, readOnly: true } : f)) : ACCOUNT_STATEMENT_FIELDS}
          initial={toValues(ACCOUNT_STATEMENT_FIELDS, dialog.statement)}
          onClose={() => setDialog(null)}
          onSubmit={(v) => saveStatement(v, dialog.statement)}
        />
      )}
      {dialog?.kind === "txn" && (
        <FormSheet title="Add transaction" description={account.name} fields={TXN_FIELDS} initial={toValues(TXN_FIELDS, null, { date: todayISO(), direction: "out" })} onClose={() => setDialog(null)} onSubmit={saveTxn} />
      )}
      {dialog?.kind === "delete" && (
        <ConfirmDialog open title={dialog.title} message={dialog.message} confirmLabel="Delete" busy={busy} error={delError} onConfirm={remove} onCancel={() => setDialog(null)} />
      )}
    </div>
  );
}
