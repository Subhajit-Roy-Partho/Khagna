"use client";
// The finder's "Compare" selection (up to 3 catalog card ids). A tiny external store so the finder rows,
// the sticky bar and the compare page all see the same list without prop drilling. Kept in sessionStorage
// so Back from the compare page still shows what was picked.
import { useSyncExternalStore } from "react";
import { MAX_COMPARE } from "./compare";

const KEY = "khagna:compare";
const EMPTY: readonly number[] = Object.freeze([]);
let current: readonly number[] = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) || "[]");
    if (Array.isArray(raw)) {
      const ids = raw.filter((n): n is number => Number.isInteger(n) && n > 0);
      current = [...new Set(ids)].slice(0, MAX_COMPARE);
    }
  } catch { /* private mode or corrupt value: start empty */ }
}

function set(next: readonly number[]) {
  current = next.length ? Object.freeze([...next]) : EMPTY;
  try { sessionStorage.setItem(KEY, JSON.stringify(current)); } catch { /* ignore */ }
  listeners.forEach((l) => l());
}

export function toggleCompare(id: number): void {
  load();
  if (current.includes(id)) set(current.filter((x) => x !== id));
  else if (current.length < MAX_COMPARE) set([...current, id]);
}

/** Replace the selection (used by the compare page so Back to the finder matches what was shown). */
export function setCompare(ids: readonly number[]): void {
  load();
  set([...new Set(ids)].filter((n) => Number.isInteger(n) && n > 0).slice(0, MAX_COMPARE));
}

export function clearCompare(): void {
  load();
  set([]);
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

function snapshot() {
  load();
  return current;
}

/** Selected catalog card ids ([] on the server and during hydration). */
export function useCompareSelection(): readonly number[] {
  return useSyncExternalStore(subscribe, snapshot, () => EMPTY);
}
