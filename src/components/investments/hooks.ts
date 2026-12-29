"use client";
// Data and in-flight guards for the investments screen.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/components/wallet/wallet-utils";
import type { Flow, Holding, Plan } from "@/lib/investments";

export type InvestData = { holdings: Holding[]; flows: Flow[]; plans: Plan[] };

/** Loads holdings, transactions and plans. Call `reload` after every change so totals stay in step with the server. */
export function useInvestData() {
  const [data, setData] = useState<InvestData | null>(null);
  const [loadError, setLoadError] = useState("");
  const [unauth, setUnauth] = useState(false);
  const load = useCallback(async () => {
    const r = await api<InvestData>("/api/investments");
    if (r.ok) {
      setData({ holdings: r.data.holdings, flows: r.data.flows, plans: r.data.plans });
      setLoadError("");
      setUnauth(false);
    } else if (r.status === 401) setUnauth(true);
    else setLoadError(r.error);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- single load on mount
    void load();
  }, [load]);
  return { data, loadError, unauth, reload: load };
}

/**
 * Keyed in-flight guard. The ref blocks a second call in the same tick (a double click), and the state
 * drives the disabled buttons. Keys let one list disable only the row being saved.
 */
export function useBusy() {
  const ref = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const run = useCallback(async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
    if (ref.current.has(key)) return undefined;
    ref.current.add(key);
    setBusy(new Set(ref.current));
    try {
      return await fn();
    } finally {
      ref.current.delete(key);
      setBusy(new Set(ref.current));
    }
  }, []);
  return { busy, isBusy: (key: string) => busy.has(key), run };
}
