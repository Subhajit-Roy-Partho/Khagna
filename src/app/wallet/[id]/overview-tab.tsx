"use client";
import { useState } from "react";
import { CreditCard, ExternalLink, Globe, Phone, Plus, ShieldAlert, Trash2 } from "lucide-react";
import type { ChoiceSlot } from "@/lib/card-options";
import { formatRate, isConditionalBenefit, rewardLabel } from "@/lib/card-match";
import { HOLDER_TYPES, type UserBenefit, type WalletCard } from "@/lib/wallet-types";
import { AUTOPAY_LABELS, CARD_KIND_LABELS, MOBILE_WALLET_LABELS, drawsOwnFunds, utilisation, type MobileWallet } from "@/lib/card-fields";
import ChoiceEditor from "@/components/wallet/ChoiceEditor";
import ConfirmDialog from "@/components/wallet/ConfirmDialog";
import { BenefitSheet, categoryLabel, placeLabel } from "@/components/wallet/BenefitForm";
import BonusSection from "./bonus-section";
import CyclePanel from "@/components/cycles/CyclePanel";
import { MONTHS, api, feeText, fmtDate, ordinal, telHref, todayISO, usd, webHref } from "@/components/wallet/wallet-utils";

type Row = {
  key: string;
  rate: number;
  type: string;
  where: string;
  text: string;
  cap: string;
  source: "catalog" | "pick" | "custom";
  ended: string;
  conditional?: boolean;
  benefitId?: number;
};

export default function OverviewTab({
  card, slots, reload, update, notify,
}: {
  card: WalletCard;
  slots: ChoiceSlot[];
  reload: () => Promise<void>;
  update: (fn: (c: WalletCard) => WalletCard) => void;
  notify: (kind: "ok" | "error", text: string) => void;
}) {
  const [today] = useState(todayISO);
  const [addOpen, setAddOpen] = useState(false);
  const [del, setDel] = useState<UserBenefit | null>(null);
  const [delBusy, setDelBusy] = useState(false);
  const [delError, setDelError] = useState("");

  const whereOf = (category: string, place: string) =>
    !place || place === "any" || place === "anywhere" || place === category ? categoryLabel(category) : `${categoryLabel(category)} · ${placeLabel(place)}`;
  const rows: Row[] = [
    ...card.benefits.map((b): Row => ({
      key: `c${b.id}`, rate: b.reward_rate, type: b.reward_type, where: whereOf(b.category, b.merchant_place),
      text: b.description, cap: b.cap, source: "catalog", ended: "", conditional: isConditionalBenefit(b),
    })),
    ...card.user_benefits.map((b): Row => ({
      key: `u${b.id}`, rate: b.reward_rate, type: b.reward_type, where: whereOf(b.category, b.merchant_place),
      text: b.description, cap: b.cap, source: b.kind === "choice" ? "pick" : "custom",
      ended: b.valid_to && b.valid_to < today ? b.valid_to : "", benefitId: b.id,
    })),
  ].sort((a, b) => Number(!!a.ended) - Number(!!b.ended) || b.rate - a.rate);

  // official cycle categories on file replace the manual "tick this quarter's categories" list
  const pickSlots = slots.filter((s) => !(s.key === "rotating" && card.cycle?.current));
  const c = card.card;
  const contacts = [
    { label: "Customer care", href: telHref(c?.customer_care ?? ""), Icon: Phone, ext: false },
    { label: "Report fraud", href: telHref(c?.fraud_number ?? ""), Icon: ShieldAlert, ext: false },
    { label: "Bank website", href: webHref(c?.bank_website ?? ""), Icon: Globe, ext: true },
    { label: "Card page", href: webHref(c?.apply_url ?? ""), Icon: ExternalLink, ext: true },
  ].filter((x) => x.href);

  async function addBenefit(payload: Record<string, unknown>): Promise<string> {
    const r = await api(`/api/wallet/${card.id}/benefits`, { method: "POST", body: payload });
    if (!r.ok) return r.error;
    notify("ok", "Custom benefit added.");
    void reload();
    return "";
  }

  async function removeBenefit() {
    if (!del) return;
    setDelBusy(true);
    setDelError("");
    const snapshot = del;
    // optimistic: drop the row now, restore it if the request fails
    update((w) => ({ ...w, user_benefits: w.user_benefits.filter((b) => b.id !== snapshot.id) }));
    const r = await api(`/api/wallet/${card.id}/benefits?benefit_id=${snapshot.id}`, { method: "DELETE" });
    setDelBusy(false);
    if (r.ok) {
      setDel(null);
      notify("ok", "Benefit removed.");
      void reload();
    } else {
      update((w) => ({ ...w, user_benefits: [...w.user_benefits, snapshot] }));
      setDelError(r.error);
    }
  }

  const holder = HOLDER_TYPES.find((h) => h.id === card.holder_type);
  const own = drawsOwnFunds(card.card_kind);
  const util = utilisation(card);
  const facts: [string, string][] = [
    ["Role", holder?.label ?? card.holder_type],
    ...(card.holder_type !== "primary" && card.primary_holder ? [["Primary holder", card.primary_holder] as [string, string]] : []),
    ["Annual fee", feeText(card)],
    ...(card.annual_fee_override !== null && card.card ? [["Listed fee", usd(card.card.annual_fee)] as [string, string]] : []),
    ...(card.card_kind && card.card_kind !== "credit" ? [["Card type", CARD_KIND_LABELS[card.card_kind]] as [string, string]] : []),
    ...(card.is_business ? [["Business", "Yes"] as [string, string]] : []),
    ...(card.virtual_card ? [["Virtual card number", "Yes"] as [string, string]] : []),
    ...(card.mobile_wallets ? [["Mobile wallets", card.mobile_wallets.split(",").map((w) => MOBILE_WALLET_LABELS[w as MobileWallet] ?? w).join(", ")] as [string, string]] : []),
    ...(card.credit_limit !== null && !own ? [["Credit limit", usd(card.credit_limit)] as [string, string]] : []),
    ...(card.balance !== null ? [["Balance", `${usd(card.balance)}${card.balance_as_of ? ` (as of ${fmtDate(card.balance_as_of)})` : ""}`] as [string, string]] : []),
    ...(util ? [["Utilisation", `${Math.round(util.pct)}% of limit`] as [string, string]] : []),
    ...(card.statement_day && !own ? [["Statement", `${ordinal(card.statement_day)} of the month`] as [string, string]] : []),
    ...(card.due_day && !own ? [["Payment due", `${ordinal(card.due_day)} of the month`] as [string, string]] : []),
    ...(card.apr !== null && !own ? [["Purchase APR", `${card.apr}%`] as [string, string]] : []),
    ...(card.promo_apr !== null && !own ? [["Promo APR", `${card.promo_apr}%${card.promo_apr_ends ? ` until ${fmtDate(card.promo_apr_ends)}` : ""}`] as [string, string]] : []),
    ...(card.autopay && card.autopay !== "none" && !own ? [["Autopay", AUTOPAY_LABELS[card.autopay]] as [string, string]] : []),
    ...(card.foreign_fee_pct !== null ? [["Foreign transaction fee", `${card.foreign_fee_pct}%`] as [string, string]] : []),
    ...(card.annual_fee_day ? [["Annual fee day", `${ordinal(card.annual_fee_day)} of ${card.fee_month ? MONTHS[card.fee_month - 1] : "the fee month"}`] as [string, string]] : []),
    ...(card.opened_on ? [["Opened", fmtDate(card.opened_on)] as [string, string]] : []),
    ...(card.closed_on ? [["Closed", fmtDate(card.closed_on)] as [string, string]] : []),
  ];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <section className="surface surface-pad grid gap-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
        {c?.image_url ? (
          // eslint-disable-next-line @next/next/no-img-element -- catalog images come from arbitrary hosts
          <img src={c.image_url} alt={`${card.display_name} card art`} className="aspect-[1.586] w-full max-w-[260px] rounded-xl border border-line object-cover sm:w-56" />
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] aspect-[1.586] w-full max-w-[260px] place-items-center rounded-xl border border-line bg-gradient-to-br from-slate-800 to-slate-600 text-white sm:w-56" role="img" aria-label="Card art placeholder">
            <div className="grid grid-cols-[minmax(0,1fr)] justify-items-center gap-1 px-3 text-center">
              <CreditCard size={28} aria-hidden />
              <span className="text-sm font-semibold">{card.display_name}</span>
              {card.last4 && <span className="tnum text-xs opacity-80">•••• {card.last4}</span>}
            </div>
          </div>
        )}
        <div className="grid grid-cols-[minmax(0,1fr)] min-w-0 gap-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="eyebrow">{k}</dt>
                <dd className="tnum break-words font-medium text-ink">{v}</dd>
              </div>
            ))}
          </dl>
          {util?.warning && (
            <p role="status" className={`notice text-[13px] ${util.level === "high" ? "notice-error" : "notice-info"}`}>{util.warning}</p>
          )}
          {contacts.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {contacts.map(({ label, href, Icon, ext }) => (
                <a key={label} href={href} className="btn btn-secondary" {...(ext ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                  <Icon size={15} aria-hidden /> {label}
                </a>
              ))}
            </div>
          ) : (
            <p className="text-[12.5px] text-ink-mute">{c ? "The catalog has no contact details for this card yet." : "Custom card: no issuer contact details."}</p>
          )}
        </div>
      </section>

      <BonusSection card={card} reload={reload} notify={notify} />

      <CyclePanel card={card} reload={reload} />

      {pickSlots.length > 0 && (
        <section aria-labelledby="choices-h" className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <h2 id="choices-h" className="section-title">Categories you choose</h2>
          {pickSlots.map((s) => (
            <ChoiceEditor
              key={s.key}
              cardId={card.id}
              slot={s}
              benefits={card.user_benefits}
              bankName={card.bank}
              activateUrl={webHref(c?.bank_website ?? "")}
              onSaved={() => { notify("ok", "Category picks saved."); void reload(); }}
            />
          ))}
        </section>
      )}

      <section aria-labelledby="benefits-h" className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="benefits-h" className="section-title">Rewards and benefits</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAddOpen(true)}>
            <Plus size={14} aria-hidden /> Add custom benefit
          </button>
        </div>
        {rows.length === 0 ? (
          <p className="surface surface-pad text-center text-sm text-ink-mute">No rewards yet. Add a custom benefit, for example 5% on groceries.</p>
        ) : (
          <div className="surface overflow-hidden">
            <table className="w-full table-fixed text-left text-sm">
              <caption className="sr-only">Rewards for {card.display_name}</caption>
              <thead className="border-b border-line bg-canvas text-[11px] uppercase tracking-wide text-ink-mute">
                <tr>
                  <th scope="col" className="w-[72px] px-3 py-2 font-semibold">Rate</th>
                  <th scope="col" className="px-2 py-2 font-semibold">Earns on</th>
                  <th scope="col" className="w-12 px-1 py-2"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => {
                  const ub = r.benefitId !== undefined ? card.user_benefits.find((b) => b.id === r.benefitId) : undefined;
                  return (
                    <tr key={r.key} className={`align-top ${r.ended ? "opacity-60" : ""}`}>
                      <td className="tnum px-3 py-2.5">
                        <span className="block text-base font-semibold text-ink">{formatRate(r.rate, r.type)}</span>
                        <span className="block text-[11px] text-ink-mute">{rewardLabel(r.type)}</span>
                      </td>
                      <td className="min-w-0 px-2 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-ink">{r.where}</span>
                          {r.source === "pick" && <span className="badge badge-brand">Your pick</span>}
                          {r.source === "custom" && <span className="badge badge-blue">Custom</span>}
                          {r.conditional && <span className="badge badge-amber">Conditional</span>}
                          {r.ended && <span className="badge badge-red">Ended {fmtDate(r.ended)}</span>}
                        </div>
                        {r.text && <p className="mt-0.5 break-words text-[12.5px] text-ink-soft">{r.text}</p>}
                        {r.cap && <p className="break-words text-[12px] text-ink-mute">{r.cap}</p>}
                        {ub?.valid_to && !r.ended && <p className="text-[12px] text-ink-mute">Valid until {fmtDate(ub.valid_to)}</p>}
                      </td>
                      <td className="px-1 py-1.5 text-right">
                        {ub && (
                          <button
                            type="button"
                            aria-label={`Remove ${r.where} benefit`}
                            className="grid grid-cols-[minmax(0,1fr)] h-11 w-11 place-items-center rounded-xl text-ink-mute hover:bg-red-50 hover:text-red-700"
                            onClick={() => { setDelError(""); setDel(ub); }}
                          >
                            <Trash2 size={16} aria-hidden />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[12px] text-ink-mute">Rates come from the card catalog and your own entries. Confirm details with your issuer.</p>
      </section>

      <BenefitSheet open={addOpen} onClose={() => setAddOpen(false)} onSubmit={addBenefit} />
      {del && (
        <ConfirmDialog
          open
          title="Remove this benefit?"
          message={`${formatRate(del.reward_rate, del.reward_type)} on ${categoryLabel(del.category)} will no longer count for this card.`}
          confirmLabel="Remove"
          busy={delBusy}
          error={delError}
          onConfirm={removeBenefit}
          onCancel={() => setDel(null)}
        />
      )}
    </div>
  );
}
