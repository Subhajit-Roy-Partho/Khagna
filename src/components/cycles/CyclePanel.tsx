"use client";
// Wallet card Overview: the live (and next announced) bonus-category cycle with an "I activated it" switch.
import { useState } from "react";
import Link from "next/link";
import { CalendarDays, Check } from "lucide-react";
import type { WalletCard } from "@/lib/wallet-types";
import type { CardCycle } from "@/lib/cycles";
import { CycleSummary } from "./CycleCalendar";
import { api, fmtDate } from "@/components/wallet/wallet-utils";

function ActivateRow({ cardId, cycle, activated, onChanged }: { cardId: number; cycle: CardCycle; activated: string; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!cycle.activation_required) return null;
  async function toggle() {
    setBusy(true);
    setErr("");
    const r = await api(`/api/wallet/${cardId}/activation`, { method: "PUT", body: { cycle_id: cycle.id, activated: !activated } });
    setBusy(false);
    if (r.ok) onChanged();
    else setErr(r.error);
  }
  return (
    <div className="mt-2">
      <button type="button" className={`btn btn-sm ${activated ? "btn-secondary" : "btn-primary"}`} onClick={toggle} disabled={busy} aria-pressed={!!activated}>
        {activated ? <><Check size={14} aria-hidden /> Activated {fmtDate(activated)}. Undo</> : busy ? "Saving…" : "I activated these categories"}
      </button>
      {!activated && <p className="mt-1 text-[12px] text-ink-mute">Purchases only earn the bonus after you activate with the issuer. This switch just stops the reminder.</p>}
      {err && <p role="alert" className="notice notice-error mt-2 text-[13px]">{err}</p>}
    </div>
  );
}

export default function CyclePanel({ card, reload }: { card: WalletCard; reload: () => Promise<void> }) {
  const cyc = card.cycle;
  if (!cyc || (!cyc.current && !cyc.next)) return null;
  return (
    <section aria-labelledby="cycle-h" className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="cycle-h" className="section-title flex items-center gap-2"><CalendarDays size={16} aria-hidden /> Bonus categories this quarter</h2>
        {card.card_id && <Link href={`/cards/${card.card_id}#calendar`} className="text-[13px] font-semibold text-brand underline">Compare past quarters</Link>}
      </div>
      {cyc.current && (
        <div>
          <CycleSummary c={cyc.current} tone="now" />
          <ActivateRow cardId={card.id} cycle={cyc.current} activated={cyc.current_activated} onChanged={() => void reload()} />
        </div>
      )}
      {cyc.next && (
        <div>
          <CycleSummary c={cyc.next} tone="next" />
          <ActivateRow cardId={card.id} cycle={cyc.next} activated={cyc.next_activated} onChanged={() => void reload()} />
        </div>
      )}
    </section>
  );
}
