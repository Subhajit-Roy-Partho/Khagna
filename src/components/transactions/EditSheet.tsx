"use client";
import { useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import Sheet from "@/components/wallet/Sheet";
import { CATEGORIES } from "@/lib/card-match";
import { normalizeDescription } from "@/lib/txn-categorize";
import { api } from "@/components/wallet/wallet-utils";
import AmountField, { parseAmountInput, type AmountKind } from "./AmountField";
import LabelPicker from "./LabelPicker";
import { isOn } from "./format";
import type { LabelInfo, TxRow } from "./types";

export type EditResult = { row: TxRow; message: string };

/** Edit one transaction. Optionally remembers the change as a rule and applies it to similar rows. */
export default function EditSheet({
  row, labels, onClose, onSaved, onDelete,
}: {
  row: TxRow;
  labels: LabelInfo[];
  onClose: () => void;
  onSaved: (r: EditResult) => void;
  onDelete: (row: TxRow) => void;
}) {
  const [date, setDate] = useState(row.posted_on);
  const [merchant, setMerchant] = useState(row.merchant);
  // stored sign: purchases positive, refunds/credits negative; the field shows the magnitude and the kind carries the sign
  const [kind, setKind] = useState<AmountKind>(row.amount < 0 ? "refund" : "purchase");
  const [amount, setAmount] = useState(String(Math.abs(row.amount)));
  const [category, setCategory] = useState(row.category || "other");
  const [note, setNote] = useState(row.note || "");
  const [excluded, setExcluded] = useState(isOn(row.excluded));
  const [names, setNames] = useState<string[]>(row.labels.map((l) => l.name));
  const [rule, setRule] = useState(false);
  const pattern = useMemo(() => normalizeDescription(row.merchant).slice(0, 80), [row.merchant]);
  const [similar, setSimilar] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  // How many OTHER rows share the merchant text (an estimate from the search endpoint; the rule engine decides on save).
  useEffect(() => {
    if (!pattern) return;
    let off = false;
    const t = setTimeout(async () => {
      const r = await api<{ total: number }>(`/api/wallet/transactions?${new URLSearchParams({ q: pattern, pageSize: "1", excluded: "all" })}`);
      if (!off && r.ok) setSimilar(Math.max(0, r.data.total - 1));
    }, 250);
    return () => { off = true; clearTimeout(t); };
  }, [pattern]);

  const dirtyRule = useMemo(() => category !== row.category || names.join("|") !== row.labels.map((l) => l.name).join("|") || excluded !== isOn(row.excluded), [category, names, excluded, row]);

  async function save() {
    setErr("");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setErr("Pick a valid date.");
    if (!merchant.trim()) return setErr("Enter the merchant.");
    const money = parseAmountInput(kind, amount);
    if (!money.ok) return setErr(money.error);
    const amt = money.value;
    setBusy(true);
    const body = {
      posted_on: date, merchant: merchant.trim(), amount: amt, category, note: note.trim(), excluded: excluded ? 1 : 0, labels: names,
      ...(rule ? { apply_similar: true, create_rule: true } : {}),
    };
    const r = await api<{ transaction: TxRow; updated_similar?: number; rule_id?: number }>(`/api/wallet/transactions/${row.id}`, { method: "PATCH", body });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    const n = r.data.updated_similar ?? 0;
    onSaved({ row: r.data.transaction, message: rule ? `Saved. Rule created; ${n} other transaction${n === 1 ? "" : "s"} updated.` : "Transaction saved." });
  }

  const id = `edit-${row.id}`;
  return (
    <Sheet
      open
      onClose={onClose}
      title="Edit transaction"
      description={row.card_name}
      dismissible={!busy}
      footer={
        <div className="flex gap-2">
          <button type="button" className="btn btn-danger" aria-label="Delete this transaction" disabled={busy} onClick={() => onDelete(row)}><Trash2 size={16} aria-hidden /></button>
          <button type="button" className="btn btn-secondary ml-auto" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{busy ? "Saving..." : "Save"}</button>
        </div>
      }
    >
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div>
          <label className="field-label" htmlFor={`${id}-date`}>Date</label>
          <input id={`${id}-date`} type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <AmountField idBase={id} kind={kind} onKind={setKind} amount={amount} onAmount={setAmount} />
        <div>
          <label className="field-label" htmlFor={`${id}-m`}>Merchant</label>
          <input id={`${id}-m`} className="input" value={merchant} maxLength={200} onChange={(e) => setMerchant(e.target.value)} />
        </div>
        <div>
          <label className="field-label" htmlFor={`${id}-c`}>Category</label>
          <select id={`${id}-c`} className="input" value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </div>
        <LabelPicker value={names} onChange={setNames} all={labels} />
        <div>
          <label className="field-label" htmlFor={`${id}-n`}>Note</label>
          <input id={`${id}-n`} className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        </div>
        <label className="flex min-h-11 items-start gap-2.5 text-sm">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={excluded} onChange={(e) => setExcluded(e.target.checked)} />
          <span>Exclude from analysis<span className="block text-xs text-ink-mute">For transfers, card payments or anything reimbursed.</span></span>
        </label>
        <div className="rounded-xl border border-line bg-canvas p-3">
          <label className="flex min-h-11 items-start gap-2.5 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={rule} onChange={(e) => setRule(e.target.checked)} />
            <span>
              Apply to {similar === null ? "other" : `about ${similar}`} similar transaction{similar === 1 ? "" : "s"} and create a rule
              <span className="block text-xs text-ink-mute">Future imports from this merchant get the same category, labels and exclusion. {!dirtyRule && "Change the category, labels or exclusion first."}</span>
            </span>
          </label>
          {rule && (
            <p className="mt-1 text-xs text-ink-mute">Rule: merchant is exactly &ldquo;{pattern}&rdquo; (ignores case, store numbers and state codes). Rows you edited yourself are never changed by rules.</p>
          )}
        </div>
        {err && <p className="notice notice-error" role="alert">{err}</p>}
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>Save</button>
      </form>
    </Sheet>
  );
}
