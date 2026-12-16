"use client";
// "Extra benefits" for one catalog card: list (soonest expiry first), Show expired toggle, add + suggest actions.
import { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { api } from "@/components/wallet/wallet-utils";
import AddExtraSheet from "./AddExtraSheet";
import ExtraCard from "./ExtraCard";
import SuggestButton from "./SuggestButton";
import type { Extra } from "./types";

export default function ExtrasSection({ cardId, bank = "" }: { cardId: number; bank?: string }) {
  const [extras, setExtras] = useState<Extra[] | null>(null);
  const [showExpired, setShowExpired] = useState(false);
  const [error, setError] = useState("");
  const [addOpen, setAddOpen] = useState(false);

  const load = useCallback(async () => {
    const r = await api<{ extras: Extra[] }>(`/api/extras?card_id=${cardId}${showExpired ? "&include_expired=1" : ""}`);
    if (r.ok) {
      setExtras(r.data.extras);
      setError("");
    } else setError(r.error);
  }, [cardId, showExpired]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on card / filter change
    void load();
  }, [load]);

  return (
    <section id="extras" aria-labelledby="extras-h" className="surface surface-pad grid grid-cols-[minmax(0,1fr)] gap-3 scroll-mt-20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="extras-h" className="section-title">Extra benefits</h2>
        <button type="button" className="chip" aria-pressed={showExpired} onClick={() => setShowExpired((v) => !v)}>
          Show expired
        </button>
      </div>
      <p className="text-[12px] leading-snug text-ink-mute">
        Shopping portals, browser extensions and activate-for-more perks. Every one has an end date. Shared by members and not checked by Khagna unless marked Verified.
      </p>

      {error && <p role="alert" className="notice notice-error">{error}</p>}

      {extras === null && !error ? (
        <div className="skeleton h-24 w-full" aria-busy="true" aria-label="Loading extra benefits" />
      ) : extras && extras.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line-strong px-3 py-4 text-center text-sm text-ink-mute">
          {showExpired ? "No extra benefits listed for this card." : "No current extra benefits listed. Know one? Add it with its end date."}
        </p>
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">
          {(extras ?? []).map((e) => (
            <li key={e.id}>
              <ExtraCard extra={e} scope={!e.card_id && e.bank ? `All ${e.bank} cards` : undefined}>
                <SuggestButton targetType="extra" targetId={e.id} label={e.title} />
              </ExtraCard>
            </li>
          ))}
        </ul>
      )}

      <div>
        <button type="button" className="btn btn-secondary" onClick={() => setAddOpen(true)}>
          <Plus size={15} aria-hidden /> Add an extra benefit
        </button>
      </div>
      {addOpen && (
        <AddExtraSheet
          open
          cardId={cardId}
          bank={bank}
          onClose={() => setAddOpen(false)}
          onSaved={() => void load()}
        />
      )}
    </section>
  );
}
