"use client";
// The holder's AI connection, kept ON THEIR DEVICE (docs/25). Khagna's server never stores the key.
//
// Where the key lives is the holder's choice:
//   "session"   sessionStorage: forgotten when the tab closes (default, safest)
//   "device"    localStorage: stays on this browser profile until removed (readable by anyone using it)
//   "encrypted" localStorage as AES-GCM ciphertext, unlocked with a passphrase typed each session
// Non-secret settings (provider, model, endpoint) always persist in localStorage.
import type { ProviderId } from "./providers";

export type KeyMode = "session" | "device" | "encrypted";

export type AiSettings = {
  provider: ProviderId;
  model: string;
  baseUrl: string;
  keyMode: KeyMode;
};

const SETTINGS = "khagna:ai:settings";
const KEY_PLAIN = "khagna:ai:key";
const KEY_ENC = "khagna:ai:key.enc";

export const DEFAULT_SETTINGS: AiSettings = { provider: "opencode_go", model: "qwen3.8-flash", baseUrl: "", keyMode: "session" };

function ls(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
function ss(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function loadSettings(): AiSettings {
  try {
    const j = JSON.parse(ls()?.getItem(SETTINGS) ?? "null") as Partial<AiSettings> | null;
    if (!j) return { ...DEFAULT_SETTINGS };
    return {
      provider: (j.provider as ProviderId) || DEFAULT_SETTINGS.provider,
      model: String(j.model ?? DEFAULT_SETTINGS.model).slice(0, 120),
      baseUrl: String(j.baseUrl ?? "").slice(0, 300),
      keyMode: j.keyMode === "device" || j.keyMode === "encrypted" ? j.keyMode : "session",
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: AiSettings): void {
  try {
    ls()?.setItem(SETTINGS, JSON.stringify(s));
  } catch {
    /* storage full or blocked: the holder simply re-enters it next time */
  }
}

// ---- passphrase encryption (WebCrypto) ----
const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (u: Uint8Array) => {
  let s = "";
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(pass: string, salt: Uint8Array, usage: KeyUsage[]): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt: salt as BufferSource, iterations: 250_000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, usage);
}

/** Encrypt text with a passphrase: "v1.salt.iv.ciphertext" (base64 parts). */
export async function encryptText(plain: string, pass: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(plain)));
  return `v1.${b64(salt)}.${b64(iv)}.${b64(ct)}`;
}

/** Inverse of encryptText. Throws when the passphrase is wrong or the data is damaged. */
export async function decryptText(packed: string, pass: string): Promise<string> {
  const [v, s, i, c] = packed.split(".");
  if (v !== "v1" || !s || !i || !c) throw new Error("Unrecognised encrypted data.");
  const key = await deriveKey(pass, unb64(s), ["decrypt"]);
  try {
    return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(i) as BufferSource }, key, unb64(c) as BufferSource));
  } catch {
    throw new Error("Wrong passphrase, or the data is damaged.");
  }
}

// ---- key storage ----
let memoryKey = ""; // unlocked / entered key for this page load

export function hasStoredEncryptedKey(): boolean {
  return !!ls()?.getItem(KEY_ENC);
}

/** The key if it can be read without a passphrase (memory, session, or device storage). */
export function readKey(mode: KeyMode): string {
  if (memoryKey) return memoryKey;
  if (mode === "session") return ss()?.getItem(KEY_PLAIN) ?? "";
  if (mode === "device") return ls()?.getItem(KEY_PLAIN) ?? "";
  return "";
}

export async function storeKey(key: string, mode: KeyMode, passphrase = ""): Promise<void> {
  clearKey();
  memoryKey = key;
  if (!key) return;
  if (mode === "session") ss()?.setItem(KEY_PLAIN, key);
  else if (mode === "device") ls()?.setItem(KEY_PLAIN, key);
  else {
    if (passphrase.length < 8) throw new Error("Use a passphrase of at least 8 characters.");
    ls()?.setItem(KEY_ENC, await encryptText(key, passphrase));
  }
}

export async function unlockKey(passphrase: string): Promise<string> {
  const packed = ls()?.getItem(KEY_ENC);
  if (!packed) throw new Error("No encrypted key is stored on this device.");
  memoryKey = await decryptText(packed, passphrase);
  return memoryKey;
}

export function clearKey(): void {
  memoryKey = "";
  try {
    ss()?.removeItem(KEY_PLAIN);
    ls()?.removeItem(KEY_PLAIN);
    ls()?.removeItem(KEY_ENC);
  } catch {
    /* ignore */
  }
}

/** Sign-out on a shared device: drop every readable copy of the key (an encrypted one is safe to keep). */
export function forgetReadableKey(): void {
  memoryKey = "";
  try {
    ss()?.removeItem(KEY_PLAIN);
    ls()?.removeItem(KEY_PLAIN);
  } catch {
    /* ignore */
  }
}
