"use client";
// "What you picked before": the holder's saved picks per month / quarter, kept after they expire.
import { useEffect, useState } from "react";
import { History } from "lucide-react";
import type { ChoiceHistoryEntry } from "@/lib/cycles";
import { api } from "./wallet-utils";

export default function ChoiceHistory({ cardId, slotKey, refreshKey }: { cardId: number; slotKey: string; refreshKey?: number }) {
  const [rows, setRows] = useState<ChoiceHistoryEntry[] | null>(null);
  useEffect(() => {
    let live = true;
    void api<{ history: ChoiceHistoryEntry[] }>(`/api/wallet/${cardId}/choices`).then((r) => {
      if (live && r.ok) setRows(r.data.history.filter((h) => h.slot_key === slotKey));
    });
    return () => {
      live = false;
    };
  }, [cardId, slotKey, refreshKey]);
  if (!rows || rows.length === 0) return null;
  return (
    <details className="mt-3 rounded-lg border border-line bg-canvas px-3 py-2">
      <summary className="flex min-h-[36px] cursor-pointer items-center gap-2 text-[13px] font-semibold text-ink">
        <History size={14} aria-hidden /> Your past picks ({rows.length})
      </summary>
      <ul className="mt-1.5 grid gap-1 pb-1 text-[13px] text-ink-soft" data-testid="choice-history">
        {rows.map((h) => (
          <li key={h.id}><span className="tnum mr-2 inline-block min-w-[64px] font-semibold text-ink">{h.label}</span>{h.labels.join(", ") || "(none)"}</li>
        ))}
      </ul>
    </details>
  );
}
