"use client";
// "On this device" store for documents read by the AI importer (docs/25). IndexedDB, same browser profile only.
// Holds the EXTRACTED data (never the original image) so a holder can keep records without sending them to Khagna's
// database. Backup & restore (docs/25) exports and re-imports these records.
import type { Extraction } from "./ai/extract";

export type VaultDoc = {
  id: string;
  title: string;
  created_at: string; // ISO timestamp
  /** free label of the card it belongs to (not a database id: this store is independent of the account) */
  card_label: string;
  extraction: Extraction;
};

const DB = "khagna-vault";
const STORE = "docs";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("This browser cannot store data on the device."));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Could not open the device store."));
  });
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const r = fn(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(r.result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error ?? new Error("Device store error."));
        };
      })
  );
}

export const newDocId = () => (crypto.randomUUID ? crypto.randomUUID() : `d${Date.now()}${Math.random().toString(36).slice(2, 8)}`);

export async function putDoc(d: VaultDoc): Promise<void> {
  await run("readwrite", (s) => s.put(d));
}

export async function listDocs(): Promise<VaultDoc[]> {
  const all = await run<VaultDoc[]>("readonly", (s) => s.getAll() as IDBRequest<VaultDoc[]>);
  return all.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function deleteDoc(id: string): Promise<void> {
  await run("readwrite", (s) => s.delete(id));
}

export async function clearVault(): Promise<void> {
  await run("readwrite", (s) => s.clear());
}

/** Merge documents (restore): existing ids are kept, new ones added. Returns how many were added. */
export async function importDocs(docs: VaultDoc[]): Promise<number> {
  const have = new Set((await listDocs()).map((d) => d.id));
  let n = 0;
  for (const d of docs) {
    if (!d || typeof d.id !== "string" || !d.extraction || have.has(d.id)) continue;
    await putDoc(d);
    n++;
  }
  return n;
}
