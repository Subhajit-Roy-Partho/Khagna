"use client";
import { useEffect, useState } from "react";
import { Pencil, Play, Plus, Trash2 } from "lucide-react";
import Sheet from "@/components/wallet/Sheet";
import ConfirmDialog from "@/components/wallet/ConfirmDialog";
import { CATEGORIES } from "@/lib/card-match";
import { api } from "@/components/wallet/wallet-utils";
import LabelPicker from "./LabelPicker";
import { catLabel, isOn } from "./format";
import type { LabelInfo, Rule } from "./types";

const ids = (r: Rule): number[] => {
  if (Array.isArray(r.set_labels)) return r.set_labels.map(Number);
  try { const v = JSON.parse(String(r.set_labels || "[]")); return Array.isArray(v) ? v.map(Number) : []; } catch { return []; }
};

type Draft = { id?: number; pattern: string; match: "contains" | "exact"; category: string; names: string[]; excluded: boolean; priority: string };
const blank: Draft = { pattern: "", match: "contains", category: "", names: [], excluded: false, priority: "0" };

export default function RulesSheet({ labels, onClose, onChanged }: { labels: LabelInfo[]; onClose: () => void; onChanged: (msg?: string) => void }) {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [del, setDel] = useState<Rule | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [info, setInfo] = useState("");
  const [pending, setPending] = useState<{ ruleId?: number; n: number } | null>(null);
  const [reload, setReload] = useState(0);
  const [lbls, setLbls] = useState(labels);

  useEffect(() => {
    let off = false;
    void (async () => {
      const r = await api<{ rules: Rule[] }>("/api/wallet/rules");
      if (off) return;
      if (r.ok) setRules(r.data.rules ?? []); else setErr(r.error);
    })();
    return () => { off = true; };
  }, [reload]);

  const nameOf = (id: number) => lbls.find((l) => l.id === id)?.name ?? `#${id}`;

  async function resolveLabelIds(names: string[]): Promise<number[] | null> {
    const out: number[] = [];
    let list = lbls;
    for (const n of names) {
      let l = list.find((x) => x.name.toLowerCase() === n.toLowerCase());
      if (!l) {
        const r = await api<{ label: { id: number; name: string; color?: string } }>("/api/wallet/labels", { method: "POST", body: { name: n } });
        if (!r.ok) { setErr(r.error); return null; }
        l = { id: r.data.label.id, name: r.data.label.name, color: r.data.label.color ?? "", usage: 0 };
        list = [...list, l];
        setLbls(list);
      }
      out.push(l.id);
    }
    return out;
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setErr(""); setInfo("");
    if (!draft.pattern.trim()) return setErr("Enter the text to match.");
    if (!draft.category && !draft.names.length && !draft.excluded) return setErr("Choose at least one thing the rule sets: a category, labels or exclusion.");
    setBusy(true);
    const lids = await resolveLabelIds(draft.names);
    if (!lids) { setBusy(false); return; }
    const body = { pattern: draft.pattern.trim(), match: draft.match, set_category: draft.category, set_labels: lids, set_excluded: draft.excluded ? 1 : 0, priority: Number(draft.priority) || 0 };
    const r = draft.id ? await api(`/api/wallet/rules/${draft.id}`, { method: "PATCH", body }) : await api("/api/wallet/rules", { method: "POST", body });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    setDraft(null); setReload((n) => n + 1); onChanged();
  }

  async function run(ruleId?: number) {
    setErr(""); setInfo(""); setPending(null); setBusy(true);
    const dry = await api<{ would_change?: number; changed?: number }>("/api/wallet/rules/apply", { method: "POST", body: { ...(ruleId ? { rule_id: ruleId } : {}), dry_run: true } });
    setBusy(false);
    if (!dry.ok) return setErr(dry.error);
    const n = dry.data.would_change ?? dry.data.changed ?? 0;
    if (n === 0) return setInfo("No transactions would change. Rows you edited yourself are never changed by rules.");
    setPending({ ruleId, n });
  }

  async function applyPending() {
    if (!pending) return;
    setBusy(true);
    const r = await api<{ changed?: number }>("/api/wallet/rules/apply", { method: "POST", body: pending.ruleId ? { rule_id: pending.ruleId } : {} });
    setBusy(false);
    const n = pending.n;
    setPending(null);
    if (!r.ok) return setErr(r.error);
    const done = r.data.changed ?? n;
    const msg = `Rules applied: ${done} transaction${done === 1 ? "" : "s"} updated.`;
    setInfo(msg); onChanged(msg);
  }

  async function remove(r: Rule) {
    setBusy(true);
    const x = await api(`/api/wallet/rules/${r.id}`, { method: "DELETE" });
    setBusy(false); setDel(null);
    if (!x.ok) return setErr(x.error);
    setReload((n) => n + 1);
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Rules"
      description="Automatic labelling for imports. The first matching rule (highest priority) sets the category; labels from every match are added. Your own edits always win."
      size="lg"
      footer={!draft && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-secondary" disabled={busy || !rules?.length} onClick={() => run()}><Play size={15} aria-hidden /> Apply all to existing</button>
          <button type="button" className="btn btn-primary ml-auto" onClick={() => { setDraft({ ...blank }); setErr(""); setInfo(""); }}><Plus size={16} aria-hidden /> New rule</button>
        </div>
      )}
    >
      {err && <p className="notice notice-error mb-3" role="alert">{err}</p>}
      {info && <p className="notice notice-info mb-3" role="status">{info}</p>}
      {pending && (
        <div className="notice mb-3 flex flex-wrap items-center gap-2" role="status">
          <span className="min-w-0 flex-1">{pending.n} transaction{pending.n === 1 ? "" : "s"} would change{pending.ruleId ? " with this rule" : ""}. Apply now?</span>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={applyPending}>Apply</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPending(null)}>Cancel</button>
        </div>
      )}

      {draft ? (
        <form onSubmit={save} className="space-y-3" aria-label={draft.id ? "Edit rule" : "New rule"}>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[1fr_9rem]">
            <div>
              <label className="field-label" htmlFor="r-pat">When the merchant</label>
              <input id="r-pat" className="input" value={draft.pattern} maxLength={80} placeholder="e.g. netflix" onChange={(e) => setDraft({ ...draft, pattern: e.target.value })} />
            </div>
            <div>
              <label className="field-label" htmlFor="r-match">Match</label>
              <select id="r-match" className="input" value={draft.match} onChange={(e) => setDraft({ ...draft, match: e.target.value as "contains" | "exact" })}>
                <option value="contains">contains</option>
                <option value="exact">is exactly</option>
              </select>
            </div>
          </div>
          <p className="text-xs text-ink-mute">Case does not matter. Text is compared after removing store numbers, state codes and card-network noise.</p>
          <div>
            <label className="field-label" htmlFor="r-cat">Set category</label>
            <select id="r-cat" className="input" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })}>
              <option value="">(leave as detected)</option>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
          <LabelPicker label="Add labels" value={draft.names} onChange={(names) => setDraft({ ...draft, names })} all={lbls} />
          <label className="flex min-h-11 items-center gap-2.5 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={draft.excluded} onChange={(e) => setDraft({ ...draft, excluded: e.target.checked })} /> Exclude from analysis
          </label>
          <div className="max-w-[10rem]">
            <label className="field-label" htmlFor="r-pri">Priority</label>
            <input id="r-pri" type="number" className="input" value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value })} />
          </div>
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Saving..." : "Save rule"}</button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
          </div>
        </form>
      ) : rules === null && !err ? (
        <div className="skeleton h-24 rounded-xl" aria-busy="true" aria-label="Loading rules" />
      ) : rules && rules.length === 0 ? (
        <p className="text-sm text-ink-mute">No rules yet. Create one here, or tick &ldquo;create a rule&rdquo; when you edit a transaction.</p>
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {(rules ?? []).map((r) => (
            <li key={r.id} className="flex items-start gap-2 p-3">
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate font-medium">{r.match === "exact" ? "is" : "contains"} &ldquo;{r.pattern}&rdquo;</p>
                <p className="mt-0.5 break-words text-xs text-ink-mute">
                  {[r.set_category && catLabel(r.set_category), ids(r).length ? `labels: ${ids(r).map(nameOf).join(", ")}` : "", isOn(r.set_excluded) ? "excluded" : "", r.priority ? `priority ${r.priority}` : ""].filter(Boolean).join(" · ")}
                </p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm !px-2" aria-label={`Apply rule ${r.pattern} to existing`} disabled={busy} onClick={() => run(r.id)}><Play size={15} aria-hidden /></button>
              <button type="button" className="btn btn-ghost btn-sm !px-2" aria-label={`Edit rule ${r.pattern}`} onClick={() => { setErr(""); setInfo(""); setDraft({ id: r.id, pattern: r.pattern, match: r.match, category: r.set_category, names: ids(r).map(nameOf), excluded: isOn(r.set_excluded), priority: String(r.priority) }); }}><Pencil size={15} aria-hidden /></button>
              <button type="button" className="btn btn-ghost btn-sm !px-2" aria-label={`Delete rule ${r.pattern}`} onClick={() => setDel(r)}><Trash2 size={15} aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
      {del && (
        <ConfirmDialog open title="Delete this rule?" message={`Rule "${del.pattern}" is removed. Transactions it already changed keep their category and labels.`} confirmLabel="Delete rule" busy={busy} onConfirm={() => remove(del)} onCancel={() => setDel(null)} />
      )}
    </Sheet>
  );
}
