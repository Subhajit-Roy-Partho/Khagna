// Client helpers for "Coming up": one fetch function, a 10 minute sessionStorage cache (per user) and a
// tiny event so the bottom-nav dot follows whatever the wallet screens just loaded. All failures are silent.
import { useEffect, useState } from "react";
import type { Deadline } from "@/lib/deadlines";
import { api, todayISO } from "./wallet-utils";

export type DeadlineCounts = { overdue: number; urgent: number; soon: number; later: number };
export type DeadlinesPayload = { today: string; deadlines: Deadline[]; counts: DeadlineCounts };

const TTL_MS = 10 * 60_000;
const EVENT = "khagna:deadlines";
const key = (email: string) => `khagna:deadlines:${email.toLowerCase()}`;
const urgentOf = (c: DeadlineCounts) => c.overdue + c.urgent;

type Cached = { at: number; urgent: number };

function readCache(email: string): Cached | null {
  try {
    const j = JSON.parse(sessionStorage.getItem(key(email)) ?? "null") as Cached | null;
    if (j && typeof j.at === "number" && typeof j.urgent === "number" && Date.now() - j.at < TTL_MS) return j;
  } catch { /* ignore */ }
  return null;
}

/** Remember the urgent count for the nav dot and tell any mounted nav about it. */
export function publishCounts(email: string, counts: DeadlineCounts): void {
  const urgent = urgentOf(counts);
  try { sessionStorage.setItem(key(email), JSON.stringify({ at: Date.now(), urgent } satisfies Cached)); } catch { /* ignore */ }
  try { window.dispatchEvent(new CustomEvent(EVENT, { detail: { email: email.toLowerCase(), urgent } })); } catch { /* ignore */ }
}

export const deadlinesUrl = (extra = "") => `/api/wallet/deadlines?today=${todayISO()}${extra}`;
export const fetchDeadlines = () => api<DeadlinesPayload>(deadlinesUrl());

let inflight: Promise<number | null> | null = null;
/** Urgent + overdue count for the nav dot: cached for 10 minutes, one request at a time, null on any failure. */
async function urgentCount(email: string): Promise<number | null> {
  const hit = readCache(email);
  if (hit) return hit.urgent;
  inflight ??= (async () => {
    const r = await fetchDeadlines();
    if (!r.ok) return null;
    publishCounts(email, r.data.counts);
    return urgentOf(r.data.counts);
  })().finally(() => { inflight = null; });
  return inflight;
}

/** true when something is overdue or due within a week; false while unknown, signed out or offline. */
export function useUrgentDot(email: string | null | undefined): boolean {
  const [state, setState] = useState<{ email: string; urgent: number } | null>(null);
  useEffect(() => {
    if (!email) return;
    let live = true;
    void urgentCount(email).then((n) => { if (live && n !== null) setState({ email, urgent: n }); });
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ email: string; urgent: number }>).detail;
      if (d && d.email === email.toLowerCase()) setState({ email, urgent: d.urgent });
    };
    window.addEventListener(EVENT, on);
    return () => { live = false; window.removeEventListener(EVENT, on); };
  }, [email]);
  return !!email && state?.email === email && state.urgent > 0;
}
