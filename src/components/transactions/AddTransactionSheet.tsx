"use client";
import { useState } from "react";
import Sheet from "@/components/wallet/Sheet";
import { api, todayISO } from "@/components/wallet/wallet-utils";
import { CATEGORIES } from "@/lib/card-match";
import AmountField, { parseAmountInput, type AmountKind } from "./AmountField";
import type { CardLite } from "./types";

/** Add one transaction by hand to one of the user's cards (source "manual"), from the all-transactions page. */
export default function AddTransactionSheet({ cards, onClose, onDone }: { cards: CardLite[]; onClose: () => void; onDone: (msg: string) => void }) {
  const [cardId, setCardId] = useState(cards.length === 1 ? String(cards[0].id) : "");
  const [date, setDate] = useState(todayISO);
  const [merchant, setMerchant] = useState("");
  const [kind, setKind] = useState<AmountKind>("purchase");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const id = "txn-add-all";

  async function save() {
    setErr("");
    if (!cardId) return setErr("Choose the card this transaction is on.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setErr("Pick a valid date.");
    if (!merchant.trim()) return setErr("Enter the merchant.");
    const money = parseAmountInput(kind, amount);
    if (!money.ok) return setErr(money.error);
    setBusy(true);
    const row: Record<string, unknown> = { posted_on: date, merchant: merchant.trim(), amount: money.value };
    if (category) row.category = category;
    if (note.trim()) row.note = note.trim();
    const r = await api<{ added: number; skipped: number }>(`/api/wallet/${cardId}/transactions`, { method: "POST", body: { transactions: [row], source: "manual" } });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    if (r.data.added === 0) return setErr("This transaction was already in the card's list, so nothing was added.");
    const card = cards.find((c) => String(c.id) === cardId);
    onDone(`Added ${merchant.trim()} (${card?.display_name ?? "card"}).`);
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Add transaction"
      description="Enter a purchase, refund or credit by hand. Nothing is sent to the card issuer."
      dismissible={!busy}
      footer={
        <div className="flex gap-2">
          <button type="button" className="btn btn-secondary ml-auto" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy || cards.length === 0} onClick={save}>{busy ? "Saving..." : "Save transaction"}</button>
        </div>
      }
    >
      {cards.length === 0 ? (
        <p className="notice">Add a card to your wallet first. Transactions belong to a card.</p>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <div>
            <label className="field-label" htmlFor={`${id}-card`}>Card</label>
            <select id={`${id}-card`} className="input w-full" value={cardId} onChange={(e) => setCardId(e.target.value)} required>
              <option value="">Choose a card</option>
              {cards.map((c) => <option key={c.id} value={c.id}>{c.display_name}{c.last4 ? ` ${c.last4}` : ""}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
            <div>
              <label className="field-label" htmlFor={`${id}-date`}>Date</label>
              <input id={`${id}-date`} type="date" className="input w-full" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div>
              <label className="field-label" htmlFor={`${id}-merchant`}>Merchant</label>
              <input id={`${id}-merchant`} className="input w-full" value={merchant} maxLength={200} onChange={(e) => setMerchant(e.target.value)} placeholder="Costco" required />
            </div>
          </div>
          <AmountField idBase={id} kind={kind} onKind={setKind} amount={amount} onAmount={setAmount} />
          <div>
            <label className="field-label" htmlFor={`${id}-cat`}>Category</label>
            <select id={`${id}-cat`} className="input w-full" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Auto-detect</option>
              {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor={`${id}-note`}>Note (optional)</label>
            <input id={`${id}-note`} className="input w-full" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          </div>
          {err && <p className="notice notice-error" role="alert">{err}</p>}
          <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>Save</button>
        </form>
      )}
    </Sheet>
  );
}
