"use client";
// Statement history of one wallet card, with the latest APR / limit / utilization (docs/27).
import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { CardStatement } from "@/lib/accounts-types";
import type { WalletCard } from "@/lib/wallet-types";
import ConfirmDialog from "@/components/wallet/ConfirmDialog";
import { api, fmtDate, usd } from "@/components/wallet/wallet-utils";
import FormSheet, { toPayload, toValues, type Values } from "./FormSheet";
import { CARD_STATEMENT_FIELDS } from "./fields";

export default function CardStatements({ card, reload, notify }: {
  card: WalletCard;
  reload: () => Promise<void>;
  notify: (kind: "ok" | "error", text: string) => void;
}) {
  const [list, setList] = useState<CardStatement[] | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<CardStatement | "new" | null>(null);
  const [del, setDel] = useState<CardStatement | null>(null);
  const [busy, setBusy] = useState(false);
  const [delError, setDelError] = useState("");
  const url = `/api/wallet/${card.id}/statements`;

  const load = useCallback(async () => {
    const r = await api<{ statements: CardStatement[] }>(url);
    if (r.ok) { setList(r.data.statements); setError(""); } else setError(r.error);
  }, [url]);
  useEffect(() => {
    let off = false;
    (async () => {
      const r = await api<{ statements: CardStatement[] }>(url);
      if (off) return;
      if (r.ok) setList(r.data.statements); else setError(r.error);
    })();
    return () => { off = true; };
  }, [url]);

  const latest = <K extends keyof CardStatement>(k: K) => list?.find((s) => s[k] !== null)?.[k] as number | undefined;
  // the card's own values win: the latest statement and the holder's edits both write them
  const apr = card.apr ?? latest("purchase_apr") ?? null;
  const limit = card.credit_limit ?? latest("credit_limit") ?? null;
  const balance = latest("statement_balance") ?? card.balance;
  const utilization = limit && balance !== null ? Math.round((Math.max(0, balance) / limit) * 100) : null;
  const tiles: [string, string][] = [
    ["Purchase APR", apr === null ? "Not set" : `${apr}%`],
    ["Credit limit", limit === null ? "Not set" : usd(limit)],
    ["Utilization", utilization === null ? "Not set" : `${utilization}%`],
  ];

  async function save(values: Values): Promise<string> {
    const edit = editing !== "new" && editing !== null;
    const body = toPayload(CARD_STATEMENT_FIELDS, values, edit);
    if (edit) Object.assign(body, { replace: true, source: editing.source });
    const r = await api(url, { method: "POST", body });
    if (!r.ok) return r.error;
    notify("ok", "Statement saved.");
    void load();
    void reload();
    return "";
  }

  async function remove() {
    if (!del) return;
    setBusy(true);
    const r = await api(`${url}?statement_id=${del.id}`, { method: "DELETE" });
    setBusy(false);
    if (!r.ok) return setDelError(r.error);
    setDel(null);
    notify("ok", "Statement deleted.");
    void load();
  }

  return (
    <section aria-labelledby="stmt-h" className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="stmt-h" className="section-title">Statements</h2>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing("new")}>
          <Plus size={14} aria-hidden /> Add statement
        </button>
      </div>
      <dl className="surface surface-pad grid grid-cols-3 gap-3 text-sm">
        {tiles.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="eyebrow">{k}</dt>
            <dd className="tnum break-words text-base font-semibold text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      {error ? (
        <p role="alert" className="notice notice-error">{error}</p>
      ) : list === null ? (
        <div className="skeleton h-20" aria-busy="true" />
      ) : list.length === 0 ? (
        <p className="surface surface-pad text-center text-sm text-ink-mute">No statements yet.</p>
      ) : (
        <ul className="surface divide-y divide-line">
          {list.map((s) => {
            const extra = CARD_STATEMENT_FIELDS.filter((f) => f.type === "number" && f.key !== "statement_balance" && s[f.key as keyof CardStatement] !== null);
            return (
              <li key={s.id} className="flex items-start gap-2 px-3.5 py-2.5">
                <details className="min-w-0 flex-1">
                  <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-x-3">
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-ink">Closed {fmtDate(s.period_end)}</span>
                      {s.due_date && <span className="block text-[12px] text-ink-mute">Due {fmtDate(s.due_date)}</span>}
                    </span>
                    <span className="tnum text-sm font-semibold text-ink">{s.statement_balance === null ? "" : usd(s.statement_balance)}</span>
                  </summary>
                  <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 pb-1 text-[12.5px] sm:grid-cols-3">
                    {s.period_start && <div><dt className="text-ink-mute">Period start</dt><dd>{fmtDate(s.period_start)}</dd></div>}
                    {extra.map((f) => (
                      <div key={f.key}><dt className="text-ink-mute">{f.label}</dt><dd className="tnum">{String(s[f.key as keyof CardStatement])}</dd></div>
                    ))}
                    {s.notes && <div className="col-span-full"><dt className="text-ink-mute">Notes</dt><dd className="break-words">{s.notes}</dd></div>}
                  </dl>
                </details>
                <button type="button" aria-label={`Edit statement of ${fmtDate(s.period_end)}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-ink-mute hover:bg-slate-100 hover:text-ink" onClick={() => setEditing(s)}>
                  <Pencil size={15} aria-hidden />
                </button>
                <button type="button" aria-label={`Delete statement of ${fmtDate(s.period_end)}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-ink-mute hover:bg-red-50 hover:text-red-700" onClick={() => { setDelError(""); setDel(s); }}>
                  <Trash2 size={16} aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {editing && (
        <FormSheet
          title={editing === "new" ? "Add statement" : "Edit statement"}
          description={card.display_name}
          fields={editing === "new" ? CARD_STATEMENT_FIELDS : CARD_STATEMENT_FIELDS.map((f) => (f.key === "period_end" ? { ...f, readOnly: true } : f))}
          initial={toValues(CARD_STATEMENT_FIELDS, editing === "new" ? null : editing)}
          onSubmit={save}
          onClose={() => setEditing(null)}
        />
      )}
      {del && (
        <ConfirmDialog
          open
          title="Delete this statement?"
          message={`The statement that closed ${fmtDate(del.period_end)} will be removed. Transactions stay.`}
          confirmLabel="Delete"
          busy={busy}
          error={delError}
          onConfirm={remove}
          onCancel={() => setDel(null)}
        />
      )}
    </section>
  );
}
