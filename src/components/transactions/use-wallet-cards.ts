"use client";
import { useEffect, useState } from "react";
import { api } from "@/components/wallet/wallet-utils";
import type { CardLite } from "./types";

/** The user's wallet cards (id + names), for the card filter and upload routing. */
export function useWalletCards(): { cards: CardLite[]; unauth: boolean; loaded: boolean } {
  const [state, setState] = useState<{ cards: CardLite[]; unauth: boolean; loaded: boolean }>({ cards: [], unauth: false, loaded: false });
  useEffect(() => {
    let off = false;
    void (async () => {
      const r = await api<{ cards: (CardLite & { status?: string })[] }>("/api/wallet");
      if (off) return;
      if (r.ok) setState({ cards: r.data.cards.map((c) => ({ id: c.id, display_name: c.display_name, last4: c.last4 ?? "", nickname: c.nickname ?? "", bank: c.bank ?? "" })), unauth: false, loaded: true });
      else setState({ cards: [], unauth: r.status === 401, loaded: true });
    })();
    return () => { off = true; };
  }, []);
  return state;
}
