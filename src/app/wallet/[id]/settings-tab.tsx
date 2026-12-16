"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import type { WalletCard } from "@/lib/wallet-types";
import ConfirmDialog from "@/components/wallet/ConfirmDialog";
import CardDetailsForm, { Field, cardToForm, formToPayload, numOrNull, validateCardForm, type CardForm } from "@/components/wallet/CardDetailsForm";
import { api } from "@/components/wallet/wallet-utils";

export default function SettingsTab({
  card, reload, notify,
}: {
  card: WalletCard;
  reload: () => Promise<void>;
  notify: (kind: "ok" | "error", text: string) => void;
}) {
  const router = useRouter();
  const custom = card.card_id === null;
  const [form, setForm] = useState<CardForm>(() => cardToForm(card));
  const [cust, setCust] = useState({ name: card.custom_name, bank: card.custom_bank, fee: String(card.custom_fee) });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [removeOpen, setRemoveOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");

  const errors = validateCardForm(form);
  const fee = numOrNull(cust.fee);
  const custErrors: Record<string, string> = {};
  if (custom) {
    if (!cust.name.trim()) custErrors.name = "Give the card a name.";
    if (!cust.bank.trim()) custErrors.bank = "Enter the bank or issuer.";
    if (fee === null || Number.isNaN(fee) || fee < 0) custErrors.fee = "Enter an annual fee of $0 or more.";
  }
  const dirty =
    JSON.stringify(form) !== JSON.stringify(cardToForm(card)) ||
    (custom && (cust.name !== card.custom_name || cust.bank !== card.custom_bank || cust.fee !== String(card.custom_fee)));
  const canSave = dirty && !saving && Object.keys(errors).length === 0 && Object.keys(custErrors).length === 0;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError("");
    const body: Record<string, unknown> = formToPayload(form, "edit");
    if (custom) {
      body.custom_name = cust.name.trim();
      body.custom_bank = cust.bank.trim();
      body.custom_fee = fee ?? 0;
    }
    const r = await api(`/api/wallet/${card.id}`, { method: "PATCH", body });
    setSaving(false);
    if (r.ok) {
      notify("ok", "Card settings saved.");
      void reload();
    } else {
      setError(r.error);
      notify("error", r.error);
    }
  }

  async function remove() {
    setRemoving(true);
    setRemoveError("");
    const r = await api(`/api/wallet/${card.id}`, { method: "DELETE" });
    setRemoving(false);
    if (r.ok) router.replace("/wallet");
    else setRemoveError(r.error);
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <form onSubmit={save} className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-5" noValidate>
        <div>
          <h2 className="section-title">Card settings</h2>
          <p className="text-[13px] text-ink-mute">Change your role, the fee you pay, balances and dates.</p>
        </div>

        {custom && (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border border-line p-3.5">
            <h3 className="text-[13px] font-semibold text-ink">Custom card</h3>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
              <Field label="Card name" error={custErrors.name}>
                <input className="input" value={cust.name} maxLength={80} onChange={(e) => setCust({ ...cust, name: e.target.value })} autoComplete="off" />
              </Field>
              <Field label="Bank / issuer" error={custErrors.bank}>
                <input className="input" value={cust.bank} maxLength={80} onChange={(e) => setCust({ ...cust, bank: e.target.value })} autoComplete="off" />
              </Field>
            </div>
            <Field label="Listed annual fee ($)" error={custErrors.fee}>
              <input className="input tnum" inputMode="decimal" value={cust.fee} onChange={(e) => setCust({ ...cust, fee: e.target.value })} autoComplete="off" />
            </Field>
          </div>
        )}

        <CardDetailsForm
          form={form}
          onChange={setForm}
          errors={errors}
          mode="edit"
          catalogFee={card.card ? card.card.annual_fee : fee !== null && !Number.isNaN(fee) ? fee : undefined}
        />

        {error && <p role="alert" className="notice notice-error">{error}</p>}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn btn-secondary" disabled={!dirty || saving} onClick={() => { setForm(cardToForm(card)); setCust({ name: card.custom_name, bank: card.custom_bank, fee: String(card.custom_fee) }); setError(""); }}>
            Discard changes
          </button>
          <button type="submit" className="btn btn-primary" disabled={!canSave}>{saving ? "Saving…" : "Save changes"}</button>
        </div>
      </form>

      <section aria-labelledby="remove-h" className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-3">
        <div>
          <h2 id="remove-h" className="section-title">Remove from wallet</h2>
          <p className="text-[13px] text-ink-mute">Deletes this card with its picks, custom benefits, offers and transactions. If you only closed the account, set its status to Closed instead.</p>
        </div>
        <div>
          <button type="button" className="btn btn-danger" onClick={() => { setRemoveError(""); setRemoveOpen(true); }}>
            <Trash2 size={15} aria-hidden /> Remove from wallet
          </button>
        </div>
      </section>

      {removeOpen && (
        <ConfirmDialog
          open
          title={`Remove ${card.display_name}?`}
          message="This permanently deletes the card and everything stored for it: picks, custom benefits, offers and transactions."
          confirmLabel="Remove card"
          busy={removing}
          error={removeError}
          onConfirm={remove}
          onCancel={() => setRemoveOpen(false)}
        />
      )}
    </div>
  );
}
