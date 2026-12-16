"use client";
import { useEffect, useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import Sheet from "@/components/wallet/Sheet";
import { CATEGORIES } from "@/lib/card-match";
import { normalizeDescription } from "@/lib/txn-categorize";
import { api } from "@/components/wallet/wallet-utils";
import LabelPicker from "./LabelPicker";
import { catLabel, isOn } from "./format";
import type { LabelInfo, LabelRef, TxRow } from "./types";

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
  const [amount, setAmount] = useState(String(row.amount));
  const [category, setCategory] = useState(row.category || "other");
  const [note, setNote] = useState(row.note || "");
  const [excluded, setExcluded] = useState(isOn(row.excluded));
  const [names, setNames] = useState<string[]>(row.labels.map((l) => l.name));
  const [rule, setRule] = useState(false);
  const [pattern, setPattern] = useState(() => normalizeDescription(row.merchant).slice(0, 80));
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
    const amt = Number(amount);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setErr("Pick a valid date.");
    if (!merchant.trim()) return setErr("Enter the merchant.");
    if (!Number.isFinite(amt) || amt === 0) return setErr("Enter a non-zero amount (negative for a refund).");
    if (rule && !pattern.trim()) return setErr("Enter the text the rule should match.");
    setBusy(true);
    const body = { posted_on: date, merchant: merchant.trim(), amount: amt, category, note: note.trim(), excluded: excluded ? 1 : 0, labels: names };
    const r = await api<{ transaction?: TxRow; row?: TxRow; similar?: number }>(`/api/wallet/transactions/${row.id}`, { method: "PATCH", body });
    if (!r.ok) { setBusy(false); setErr(r.error); return; }
    const got = r.data.transaction ?? r.data.row;
    const byName = new Map(labels.map((l) => [l.name.toLowerCase(), l]));
    const merged: TxRow = got ?? {
      ...row, posted_on: date, merchant: merchant.trim(), amount: amt, category, note: note.trim(), excluded: excluded ? 1 : 0, reviewed: 1,
      labels: names.map((n): LabelRef => { const k = byName.get(n.toLowerCase()); return k ? { id: k.id, name: k.name, color: k.color } : { id: -1, name: n, color: "" }; }),
    };
    let message = "Transaction saved.";
    if (rule) {
      const ids = merged.labels.map((l) => l.id).filter((x) => x > 0);
      const mk = await api<{ rule?: { id: number }; id?: number }>("/api/wallet/rules", {
        method: "POST",
        body: { pattern: pattern.trim(), match: "contains", set_category: category, set_labels: ids, set_excluded: excluded ? 1 : 0 },
      });
      if (!mk.ok) { setBusy(false); setErr(`Saved, but the rule failed: ${mk.error}`); onSaved({ row: merged, message: "Transaction saved." }); return; }
      const ruleId = mk.data.rule?.id ?? mk.data.id;
      const ap = await api<{ changed?: number; updated?: number }>("/api/wallet/rules/apply", { method: "POST", body: ruleId ? { rule_id: ruleId } : {} });
      const n = ap.ok ? (ap.data.changed ?? ap.data.updated ?? 0) : 0;
      message = `Saved. Rule created${ap.ok ? `; ${n} other transaction${n === 1 ? "" : "s"} updated` : "; applying it failed, run it from Rules"}.`;
    }
    setBusy(false);
    onSaved({ row: merged, message });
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
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor={`${id}-date`}>Date</label>
            <input id={`${id}-date`} type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className="field-label" htmlFor={`${id}-amt`}>Amount</label>
            <input id={`${id}-amt`} type="number" inputMode="decimal" step="0.01" className="input" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
        </div>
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
              Apply to {similar === null ? "similar" : similar} similar transaction{similar === 1 ? "" : "s"} and create a rule
              <span className="block text-xs text-ink-mute">Future imports from this merchant get the same category, labels and exclusion. {!dirtyRule && "Change the category, labels or exclusion first."}</span>
            </span>
          </label>
          {rule && (
            <div className="mt-2">
              <label className="field-label" htmlFor={`${id}-p`}>When the merchant contains</label>
              <input id={`${id}-p`} className="input" value={pattern} maxLength={80} onChange={(e) => setPattern(e.target.value)} />
              <p className="mt-1 text-xs text-ink-mute">Ignores case, store numbers and state codes. Rule: {catLabel(category)}{names.length ? `, labels ${names.join(", ")}` : ""}{excluded ? ", excluded" : ""}.</p>
            </div>
          )}
        </div>
        {err && <p className="notice notice-error" role="alert">{err}</p>}
        <button type="submit" className="sr-only" tabIndex={-1}>Save</button>
      </form>
    </Sheet>
  );
}
