"use client";
// Add-a-card flow: 1) pick from the catalog (or custom) 2) details 3) choice categories.
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, ChevronRight, CreditCard, PencilLine, Plus, Search, Trash2 } from "lucide-react";
import type { BenefitRow, CardRow } from "@/lib/card-match";
import { getCardOptions } from "@/lib/card-options";
import { addDays, hasActiveSignup } from "@/lib/signup-bonus";
import Sheet from "./Sheet";
import BonusEndsField, { assumedBonusDeadline, useBonusDeadline } from "./BonusEndsField";
import ChoiceEditor from "./ChoiceEditor";
import { cycleLabel, type CardCycle } from "@/lib/cycles";
import BenefitForm, { benefitPayload, emptyBenefit, validateBenefit, type BenefitDraft } from "./BenefitForm";
import CardDetailsForm, { EMPTY_CARD_FORM, Field, formToPayload, numOrNull, validateCardForm, type CardForm } from "./CardDetailsForm";
import { api, usd } from "./wallet-utils";

type CatalogCard = { card: CardRow; benefits: BenefitRow[] };
type Picked = { kind: "catalog"; card: CardRow } | { kind: "custom" };
type Step = "pick" | "details" | "choices";

// the catalog is the same for everyone and rarely changes: fetch once per page load
let catalogCache: CatalogCard[] | null = null;

export default function AddCardSheet({
  onClose,
  onChanged,
  onCreated,
  ownedCatalogIds = [],
}: {
  onClose: () => void;
  /** a card was created or its picks changed: refetch the wallet */
  onChanged: () => void;
  /** a card was created and the sheet is closing without the choices step */
  onCreated?: (name: string) => void;
  /** catalog ids already in the wallet (just a hint, duplicates are allowed) */
  ownedCatalogIds?: number[];
}) {
  const [step, setStep] = useState<Step>("pick");
  const [catalog, setCatalog] = useState<CatalogCard[] | null>(() => catalogCache);
  const [catError, setCatError] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Picked | null>(null);
  const [form, setForm] = useState<CardForm>(EMPTY_CARD_FORM);
  const [custom, setCustom] = useState({ name: "", bank: "", fee: "0" });
  const [customBens, setCustomBens] = useState<BenefitDraft[]>([]);
  const [bonus, setBonus] = useState({ text: "", reward: "", target: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<{ id: number; bank: string; name: string; url: string; catalogId?: number } | null>(null);
  // official categories on file for the live quarter (rotating cards): shown instead of the manual tick list
  const [liveCycle, setLiveCycle] = useState<CardCycle | null>(null);
  const [savedPicks, setSavedPicks] = useState(false);
  const catalogDays = picked?.kind === "catalog" ? Number(picked.card.signup_days ?? 0) : 0;
  // never blank: assumed from the opening date + offer window, else today + 90 days, until the user picks one
  const deadline = useBonusDeadline("", false, assumedBonusDeadline(form.opened_on, catalogDays), catalogDays > 0 && !!form.opened_on);

  useEffect(() => {
    if (catalogCache) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/cards");
        const j = await r.json();
        if (!j.ok) throw new Error(j.error || "Could not load the card catalog.");
        catalogCache = j.results as CatalogCard[];
        if (!cancelled) setCatalog(catalogCache);
      } catch (e) {
        if (!cancelled) setCatError(e instanceof Error ? e.message : "Could not load the card catalog.");
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const groups = useMemo(() => {
    if (!catalog) return [];
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = catalog.filter(({ card }) => {
      const hay = `${card.bank} ${card.name}`.toLowerCase();
      return tokens.every((t) => hay.includes(t));
    });
    const by = new Map<string, CardRow[]>();
    for (const { card } of rows) by.set(card.bank, [...(by.get(card.bank) ?? []), card]);
    return [...by.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([bank, cards]) => ({ bank, cards: cards.sort((a, b) => a.name.localeCompare(b.name)) }));
  }, [catalog, query]);

  const cardErrors = validateCardForm(form);
  const customFee = numOrNull(custom.fee);
  const customErrors: Record<string, string> = {};
  if (picked?.kind === "custom") {
    if (!custom.name.trim()) customErrors.name = "Give the card a name.";
    if (!custom.bank.trim()) customErrors.bank = "Enter the bank or issuer.";
    if (customFee === null || Number.isNaN(customFee) || customFee < 0) customErrors.fee = "Enter an annual fee of $0 or more.";
    if (customBens.some((b) => validateBenefit(b))) customErrors.benefits = "Fix the reward rate on each benefit.";
  }
  const bonusTarget = numOrNull(bonus.target);
  const bonusErr = bonusTarget !== null && (Number.isNaN(bonusTarget) || bonusTarget < 0) ? "Enter $0 or more, or leave empty." : "";
  // the first reason Save is blocked, shown next to the disabled button (empty fields are not shown as field errors)
  const saveBlocker = bonusErr || customErrors.name || customErrors.bank || customErrors.fee || customErrors.benefits || Object.values(cardErrors)[0] || "";
  const canSave = !saveBlocker && !saving;

  function choose(p: Picked) {
    setPicked(p);
    setError("");
    setStep("details");
  }

  async function save() {
    if (!picked || !canSave) return;
    setSaving(true);
    setError("");
    const base: Record<string, unknown> = formToPayload(form, "create");
    if (bonus.text.trim()) base.bonus_text = bonus.text.trim();
    if (bonus.reward.trim()) base.bonus_reward = bonus.reward.trim();
    if (bonusTarget !== null) base.bonus_target_spend = bonusTarget;
    if (bonus.text.trim() || bonus.reward.trim() || bonusTarget !== null) {
      // an untouched assumed date is left to the server, which computes the same date and flags it as assumed
      if (!deadline.assumed) base.bonus_deadline = deadline.value;
    }
    const body: Record<string, unknown> =
      picked.kind === "catalog"
        ? { ...base, card_id: picked.card.id }
        : {
            ...base,
            custom: {
              name: custom.name.trim(),
              bank: custom.bank.trim(),
              annual_fee: customFee ?? 0,
              benefits: customBens.map(benefitPayload),
            },
          };
    const r = await api<{ id: number }>("/api/wallet", { method: "POST", body });
    setSaving(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    onChanged();
    const bank = picked.kind === "catalog" ? picked.card.bank : custom.bank.trim();
    const name = picked.kind === "catalog" ? picked.card.name : custom.name.trim();
    if (picked.kind === "catalog" && getCardOptions(bank, name).length > 0) {
      const catalogId = picked.kind === "catalog" ? Number(picked.card.id) : undefined;
      setCreated({ id: r.data.id, bank, name, url: picked.kind === "catalog" ? picked.card.bank_website : "", catalogId });
      setLiveCycle(null);
      if (catalogId) void api<{ current: CardCycle | null }>(`/api/cycles?card_id=${catalogId}`).then((c) => c.ok && setLiveCycle(c.data.current));
      setStep("choices");
    } else {
      onCreated?.(name);
      onClose();
    }
  }

  const title = step === "pick" ? "Add a card" : step === "details" ? "Card details" : "Pick your categories";
  const description =
    step === "pick" ? "Choose from the catalog or add your own." : step === "choices" ? "This card has categories you choose. You can also do this later." : undefined;

  let footer: React.ReactNode = null;
  if (step === "details") {
    footer = (
      <div className="space-y-2">
        {!canSave && !saving && (
          <p id="add-card-save-why" className="text-right text-xs font-medium text-red-700" aria-live="polite">{saveBlocker || "Fill in the card details to save."}</p>
        )}
        <div className="flex gap-2 sm:justify-between">
          <button type="button" className="btn btn-secondary" onClick={() => setStep("pick")} disabled={saving}>
            <ArrowLeft size={15} aria-hidden /> Back
          </button>
          <button type="button" className="btn btn-primary flex-1 sm:flex-none" onClick={save} disabled={!canSave} aria-describedby={!canSave ? "add-card-save-why" : undefined}>
            {saving ? "Saving…" : "Save card"}
          </button>
        </div>
      </div>
    );
  } else if (step === "choices") {
    footer = (
      <div className="flex justify-end">
        <button type="button" className={`btn ${savedPicks ? "btn-primary" : "btn-secondary"}`} onClick={onClose}>
          {savedPicks ? "Done" : "Skip for now"}
        </button>
      </div>
    );
  }

  const selectedName = picked?.kind === "catalog" ? picked.card.name : custom.name.trim() || "Custom card";
  const selectedBank = picked?.kind === "catalog" ? picked.card.bank : custom.bank.trim();

  return (
    <Sheet open onClose={onClose} title={title} description={description} size="lg" footer={footer} dismissible={!saving} scrollKey={step}>
      {step === "pick" && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-mute" aria-hidden />
            <input
              type="search"
              className="input !mt-0 !pl-9"
              placeholder="Search by card or bank"
              aria-label="Search the card catalog"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              enterKeyHint="search"
            />
          </div>
          <button
            type="button"
            onClick={() => choose({ kind: "custom" })}
            className="flex min-h-[56px] w-full items-center gap-3 rounded-xl border border-dashed border-line-strong bg-white px-3 py-2.5 text-left transition hover:border-brand hover:bg-brand-soft"
          >
            <span className="icon-tile shrink-0" aria-hidden><PencilLine size={17} /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-ink">My card isn&apos;t listed: add a custom card</span>
              <span className="block text-[12.5px] text-ink-mute">Enter the name, bank, fee and rewards yourself.</span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-ink-mute" aria-hidden />
          </button>

          {catError && <p role="alert" className="notice notice-error">{catError} You can still add a custom card.</p>}
          {!catalog && !catError && (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-2" aria-busy="true" aria-label="Loading catalog">
              {[0, 1, 2, 3].map((i) => (<div key={i} className="skeleton h-14" />))}
            </div>
          )}
          {catalog && groups.length === 0 && (
            <p className="py-6 text-center text-sm text-ink-mute">No catalog card matches &ldquo;{query}&rdquo;. Try a different word, or add a custom card above.</p>
          )}
          {groups.map((g) => (
            <section key={g.bank} aria-label={g.bank}>
              <h3 className="eyebrow mb-1.5 px-1">{g.bank}</h3>
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
                {g.cards.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => choose({ kind: "catalog", card: c })}
                      className="flex min-h-[56px] w-full items-center gap-3 rounded-xl border border-line bg-white px-3 py-2 text-left transition hover:border-line-strong hover:bg-slate-50"
                    >
                      <span className="grid grid-cols-[minmax(0,1fr)] h-9 w-9 shrink-0 place-items-center rounded-lg border border-line bg-canvas text-ink-mute" aria-hidden><CreditCard size={17} /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-ink">{c.name}</span>
                        <span className="block truncate text-[12.5px] text-ink-mute">
                          {c.bank} · <span className="tnum">{c.annual_fee > 0 ? `${usd(c.annual_fee)}/yr` : "No annual fee"}</span>
                        </span>
                      </span>
                      {ownedCatalogIds.includes(c.id) && <span className="badge badge-brand shrink-0">In wallet</span>}
                      <ChevronRight size={16} className="shrink-0 text-ink-mute" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {step === "details" && picked && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
          <div className="flex items-center gap-3 rounded-xl border border-line bg-canvas px-3 py-2.5">
            <span className="icon-tile shrink-0" aria-hidden><CreditCard size={17} /></span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">{selectedName}</p>
              <p className="truncate text-[12.5px] text-ink-mute">
                {selectedBank || "Custom card"}
                {picked.kind === "catalog" && <> · <span className="tnum">{picked.card.annual_fee > 0 ? `${usd(picked.card.annual_fee)}/yr listed` : "No annual fee"}</span></>}
              </p>
            </div>
          </div>

          {picked.kind === "custom" && (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-xl border border-line p-3.5">
              <h3 className="section-title">About this card</h3>
              <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
                <Field label="Card name" error={custom.name === "" ? undefined : customErrors.name}>
                  <input className="input" value={custom.name} maxLength={80} onChange={(e) => setCustom({ ...custom, name: e.target.value })} placeholder="e.g. PayPal Cashback Mastercard" autoComplete="off" />
                </Field>
                <Field label="Bank / issuer" error={custom.bank === "" ? undefined : customErrors.bank}>
                  <input className="input" value={custom.bank} maxLength={80} onChange={(e) => setCustom({ ...custom, bank: e.target.value })} placeholder="e.g. Synchrony" autoComplete="off" />
                </Field>
              </div>
              <Field label="Annual fee ($)" error={customErrors.fee}>
                <input className="input tnum" inputMode="decimal" value={custom.fee} onChange={(e) => setCustom({ ...custom, fee: e.target.value })} autoComplete="off" />
              </Field>

              <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[13px] font-semibold text-ink">Rewards</h4>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCustomBens([...customBens, emptyBenefit()])}>
                    <Plus size={14} aria-hidden /> Add reward
                  </button>
                </div>
                {customBens.length === 0 && <p className="text-[12.5px] text-ink-mute">Optional. Add each bonus category, for example 5% on groceries.</p>}
                {customBens.map((b, i) => (
                  <div key={i} className="rounded-lg border border-line bg-canvas p-3">
                    <BenefitForm
                      value={b}
                      onChange={(v) => setCustomBens(customBens.map((x, j) => (j === i ? v : x)))}
                      showValidTo={false}
                      idPrefix={`cb${i}`}
                    />
                    <button type="button" className="btn btn-ghost btn-sm mt-2 text-red-700" onClick={() => setCustomBens(customBens.filter((_, j) => j !== i))}>
                      <Trash2 size={14} aria-hidden /> Remove reward
                    </button>
                  </div>
                ))}
                {customErrors.benefits && <p role="alert" className="text-[12px] font-medium text-red-700">{customErrors.benefits}</p>}
              </div>
            </div>
          )}

          <CardDetailsForm
            form={form}
            onChange={setForm}
            errors={cardErrors}
            mode="create"
            catalogFee={picked.kind === "catalog" ? picked.card.annual_fee : customFee !== null && !Number.isNaN(customFee) ? customFee : undefined}
          />
          <details className="rounded-xl border border-line p-3.5">
            <summary className="flex min-h-[44px] cursor-pointer items-center text-sm font-semibold text-ink">Sign-up bonus (optional)</summary>
            <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-3">
              <p className="text-[12.5px] text-ink-mute">Track a welcome bonus with a spend target. You can also do this later from the card page.</p>
              {picked.kind === "catalog" && hasActiveSignup(picked.card) && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm justify-self-start"
                  onClick={() => {
                    const c = picked.card;
                    const days = Number(c.signup_days ?? 0);
                    if (days > 0 && form.opened_on) deadline.set(addDays(form.opened_on, days));
                    setBonus({
                      text: c.signup_text ?? "",
                      reward: c.signup_amount ? `${Number(c.signup_amount).toLocaleString("en-US")} ${c.signup_type ?? ""}`.trim() : "",
                      target: Number(c.signup_spend ?? 0) > 0 ? String(c.signup_spend) : "",
                    });
                  }}
                >
                  Fill from the catalog offer
                </button>
              )}
              <Field label="Offer text">
                <input className="input" value={bonus.text} maxLength={160} onChange={(e) => setBonus({ ...bonus, text: e.target.value })} placeholder="Earn 60,000 points after $4,000 in 3 months" autoComplete="off" />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Reward">
                  <input className="input" value={bonus.reward} maxLength={80} onChange={(e) => setBonus({ ...bonus, reward: e.target.value })} placeholder="60,000 points" autoComplete="off" />
                </Field>
                <Field label="Target spend ($)" error={bonusErr}>
                  <input className="input tnum" inputMode="decimal" value={bonus.target} onChange={(e) => setBonus({ ...bonus, target: e.target.value })} placeholder="4000" autoComplete="off" />
                </Field>
              </div>
              <BonusEndsField value={deadline.value} assumed={deadline.assumed} onChange={deadline.set} openedOn={form.opened_on} idPrefix="add-ends" />
            </div>
          </details>
          {error && <p role="alert" className="notice notice-error">{error}</p>}
        </div>
      )}

      {step === "choices" && created && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <p className="notice notice-info flex items-start gap-2 text-[13px]">
            <Check size={15} className="mt-0.5 shrink-0" aria-hidden /> {created.name} was added to your wallet.
          </p>
          {liveCycle && (
            <p className="notice notice-info text-[13px]" data-testid="add-live-cycle">
              {cycleLabel(liveCycle)} bonus categories ({liveCycle.categories.map((c) => c.label).join(", ")}) are applied automatically.
              {liveCycle.activation_required ? " Remember to activate them with the issuer." : ""}
            </p>
          )}
          {getCardOptions(created.bank, created.name).filter((slot) => !(slot.key === "rotating" && liveCycle)).map((slot) => (
            <ChoiceEditor
              key={slot.key}
              cardId={created.id}
              slot={slot}
              benefits={[]}
              bankName={created.bank}
              activateUrl={created.url}
              onSaved={() => {
                setSavedPicks(true);
                onChanged();
              }}
            />
          ))}
        </div>
      )}
    </Sheet>
  );
}
