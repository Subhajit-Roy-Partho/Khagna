"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowLeft, ChevronRight, Landmark, Plus, Upload } from "lucide-react";
import { ACCOUNT_TYPES, type BankAccount } from "@/lib/accounts-types";
import scanAccount from "@/components/accounts/scanAccount";
import FormSheet, { toPayload, toValues, type Values } from "@/components/accounts/FormSheet";
import { ACCOUNT_FIELDS } from "@/components/accounts/fields";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import { api, fmtDate, usd } from "@/components/wallet/wallet-utils";

type Data = { accounts: BankAccount[]; summary: { accounts: number; open: number; total_balance: number } };
const DEFAULTS = { type: "checking", holder_type: "primary", status: "active" };

export default function AccountsClient() {
  const { status } = useSession();
  if (status === "loading") return <div className="skeleton h-40" aria-busy="true" aria-label="Loading accounts" />;
  if (status === "unauthenticated") return <SignInPrompt text="Sign in to see your bank accounts." />;
  return <Accounts />;
}

function Accounts() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    const r = await api<Data>("/api/wallet/accounts");
    if (r.ok) { setData(r.data); setError(""); } else setError(r.error);
  }, []);
  useEffect(() => {
    let off = false;
    (async () => {
      const r = await api<Data>("/api/wallet/accounts");
      if (off) return;
      if (r.ok) setData(r.data); else setError(r.error);
    })();
    return () => { off = true; };
  }, []);

  async function add(values: Values): Promise<string> {
    const r = await api<{ id: number }>("/api/wallet/accounts", { method: "POST", body: toPayload(ACCOUNT_FIELDS, values, false) });
    if (!r.ok) return r.error;
    router.push(`/wallet/accounts/${r.data.id}`);
    return "";
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <Link href="/wallet" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink">
        <ArrowLeft size={15} aria-hidden /> Wallet
      </Link>
      <div className="page-header">
        <div>
          <h1 className="page-title">Bank accounts</h1>
          <p className="page-sub">Checking and savings, with statements and transactions. Last 4 digits only.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/wallet/import" className="btn btn-secondary" data-testid="import-link"><Upload size={16} aria-hidden /> Import files</Link>
          <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Plus size={16} aria-hidden /> Add account</button>
        </div>
      </div>
      {error && (
        <div role="alert" className="notice notice-error flex flex-wrap items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>Try again</button>
        </div>
      )}
      {!data ? (
        !error && <div className="skeleton h-32" aria-busy="true" />
      ) : data.accounts.length === 0 ? (
        <p className="surface surface-pad text-center text-sm text-ink-mute">No accounts yet. Add your checking or savings account.</p>
      ) : (
        <>
          <div className="surface surface-pad">
            <p className="eyebrow">Total balance, open accounts</p>
            <p className="tnum text-2xl font-semibold text-ink">{usd(data.summary.total_balance)}</p>
          </div>
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
            {data.accounts.map((a) => (
              <li key={a.id}>
                <Link href={`/wallet/accounts/${a.id}`} className="surface surface-hover flex min-h-[80px] items-center gap-3 p-3.5">
                  <span className="icon-tile shrink-0" aria-hidden><Landmark size={17} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-ink">{a.name}</span>
                    <span className="block truncate text-[12.5px] text-ink-mute">
                      {a.bank} · {ACCOUNT_TYPES.find((t) => t.id === a.type)?.label}{a.last4 ? ` · •••• ${a.last4}` : ""}
                    </span>
                    {a.status !== "active" && <span className="badge badge-red mt-1 capitalize">{a.status}</span>}
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="tnum block text-sm font-semibold text-ink">{a.balance === null ? "" : usd(a.balance)}</span>
                    {a.balance_as_of && <span className="block text-[11px] text-ink-mute">{fmtDate(a.balance_as_of)}</span>}
                  </span>
                  <ChevronRight size={16} className="shrink-0 text-ink-mute" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {adding && <FormSheet title="Add bank account" extra={scanAccount} fields={ACCOUNT_FIELDS} initial={toValues(ACCOUNT_FIELDS, null, DEFAULTS)} onSubmit={add} onClose={() => setAdding(false)} />}
    </div>
  );
}
