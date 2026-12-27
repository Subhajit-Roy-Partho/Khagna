"use client";
// Backup to the holder's OWN Google Drive (docs/26), straight from the browser. Khagna's server is never involved:
// there is no server route, no token passes through Khagna, nothing is logged.
//
//  - Sign-in is Google Identity Services (GIS), token model. Scope: drive.appdata ONLY. That is a hidden folder that
//    belongs to this OAuth client; it cannot see or change any other file of the holder's Drive.
//  - The OAuth client ID is public and is typed by the holder (Khagna has no operator-wide Google project). It is kept in
//    localStorage under khagna:backup:gclient. There is no client secret anywhere.
//  - The access token lives in a module variable: never in storage, never in a URL, gone on reload.
//  - The only hosts contacted are accounts.google.com (GIS script and sign-in popup), and www.googleapis.com (Drive API).

export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
export const GCLIENT_KEY = "khagna:backup:gclient";
const GIS_SRC = "https://accounts.google.com/gsi/client";
const API = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
/** Google accepts multipart uploads up to 5 MB; anything bigger goes through the resumable protocol. */
const MULTIPART_MAX = 4 * 1024 * 1024;
const NAME_RE = /^khagna-backup-.+\.json$/;
const ID_RE = /^[A-Za-z0-9_-]{5,200}$/;

export type DriveFile = { id: string; name: string; size: number; modifiedTime: string };
export type DriveErrorCode = "auth" | "permission" | "api_disabled" | "quota" | "rate" | "not_found" | "network" | "blocked" | "cancelled" | "other";

export class DriveError extends Error {
  constructor(message: string, public code: DriveErrorCode = "other", public status = 0) {
    super(message);
    this.name = "DriveError";
  }
}

// ---- minimal GIS typings (only what is used)
type TokenResponse = { access_token?: string; expires_in?: number | string; error?: string; error_description?: string; scope?: string };
type TokenClient = { requestAccessToken: (o?: { prompt?: string }) => void };
type GisWindow = Window & {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (c: {
          client_id: string;
          scope: string;
          callback: (r: TokenResponse) => void;
          error_callback?: (e: { type?: string; message?: string }) => void;
          prompt?: string;
        }) => TokenClient;
        revoke: (token: string, done?: () => void) => void;
        hasGrantedAllScopes?: (r: TokenResponse, ...scopes: string[]) => boolean;
      };
    };
  };
};
const gw = (): GisWindow => window as GisWindow;

// ---- client id (public identifier, stored in this browser only)
/** Google OAuth web client IDs look like 1234567890-abc123def.apps.googleusercontent.com */
export function isValidClientId(id: string): boolean {
  return /^[0-9]{6,}-[a-z0-9_]{6,}\.apps\.googleusercontent\.com$/i.test(id.trim());
}
export function getClientId(): string {
  try {
    return localStorage.getItem(GCLIENT_KEY) ?? "";
  } catch {
    return "";
  }
}
export function setClientId(id: string): void {
  try {
    const v = id.trim();
    if (v) localStorage.setItem(GCLIENT_KEY, v);
    else localStorage.removeItem(GCLIENT_KEY);
  } catch {
    /* storage blocked: the holder re-enters it next time */
  }
}

// ---- Google Identity Services
let gisPromise: Promise<void> | null = null;

/** Load Google's sign-in script once. Resolves when window.google.accounts.oauth2 exists. */
export function loadGis(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new DriveError("Google sign-in needs a browser.", "other"));
  if (gw().google?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise<void>((resolve, reject) => {
    const fail = () => {
      gisPromise = null;
      document.getElementById("khagna-gis")?.remove();
      reject(new DriveError("Could not load Google sign-in. Check your connection, or turn off an ad or privacy blocker for this page, then try again.", "blocked"));
    };
    const s = document.createElement("script");
    s.id = "khagna-gis";
    s.src = GIS_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => {
      if (gw().google?.accounts?.oauth2) resolve();
      else fail();
    };
    s.onerror = fail;
    document.head.appendChild(s);
    setTimeout(() => {
      if (!gw().google?.accounts?.oauth2) fail();
    }, 15000);
  });
  return gisPromise;
}

// ---- access token: memory only
let token: { value: string; expiresAt: number } | null = null;

export function hasToken(): boolean {
  return !!token && token.expiresAt - 30_000 > Date.now();
}
/** Drop the token from memory (not revoked at Google). */
export function forgetToken(): void {
  token = null;
}
/** Revoke the grant at Google and forget the token. Safe to call when not connected. */
export async function disconnect(): Promise<void> {
  const t = token?.value;
  token = null;
  if (!t) return;
  try {
    await loadGis();
    await new Promise<void>((res) => {
      gw().google?.accounts?.oauth2?.revoke(t, () => res());
      setTimeout(res, 4000);
    });
  } catch {
    /* the token was dropped locally; it expires within the hour anyway */
  }
}

/**
 * Get an access token for the Drive app-data folder. `interactive` shows Google's account / consent popup and must run
 * from a tap or click (browsers block popups otherwise); false tries silently (prompt "none") and fails with code
 * "auth" when the holder must sign in again. A still-valid token is reused.
 */
export async function requestToken(clientId: string, interactive: boolean): Promise<string> {
  if (hasToken()) return token!.value;
  const id = clientId.trim();
  if (!isValidClientId(id)) throw new DriveError("Enter a valid Google OAuth client ID (it ends in .apps.googleusercontent.com).", "other");
  await loadGis();
  const oauth2 = gw().google?.accounts?.oauth2;
  if (!oauth2) throw new DriveError("Google sign-in is not available in this browser.", "blocked");
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };
    const client = oauth2.initTokenClient({
      client_id: id,
      scope: DRIVE_SCOPE,
      callback: (r) =>
        done(() => {
          if (r.error || !r.access_token) {
            const e = r.error ?? "";
            if (e === "access_denied") return reject(new DriveError("Google access was not granted. Tap Connect again and allow Khagna to use its own hidden backup folder.", "cancelled"));
            if (e === "interaction_required" || e === "login_required" || e === "consent_required") return reject(new DriveError("Sign in to Google again to continue.", "auth"));
            if (e === "invalid_client" || e === "unauthorized_client") return reject(new DriveError("Google does not accept this client ID for this website. Check the client ID and that this site's address is listed under Authorized JavaScript origins.", "permission"));
            return reject(new DriveError("Google sign-in failed. Try again.", "auth"));
          }
          if (oauth2.hasGrantedAllScopes && !oauth2.hasGrantedAllScopes(r, DRIVE_SCOPE)) {
            return reject(new DriveError("The Google Drive app-data permission was not ticked. Connect again and leave that permission on.", "permission"));
          }
          const secs = Number(r.expires_in) || 3600;
          token = { value: r.access_token, expiresAt: Date.now() + secs * 1000 };
          resolve(r.access_token);
        }),
      error_callback: (e) =>
        done(() => {
          if (e?.type === "popup_closed") return reject(new DriveError("The Google window was closed before sign-in finished.", "cancelled"));
          if (e?.type === "popup_failed_to_open") return reject(new DriveError("Your browser blocked the Google sign-in window. Allow pop-ups for this site and tap Connect again.", "blocked"));
          reject(new DriveError("Google sign-in could not start. Try again.", "auth"));
        }),
    });
    try {
      client.requestAccessToken({ prompt: interactive ? "" : "none" });
    } catch {
      done(() => reject(new DriveError("Google sign-in could not start. Try again.", "auth")));
    }
    // a silent request that never answers (third-party cookies blocked) must not hang the screen
    setTimeout(() => done(() => reject(new DriveError(interactive ? "Google did not answer. Try again." : "Sign in to Google again to continue.", "auth"))), interactive ? 120_000 : 8000);
  });
}

// ---- Drive REST
async function parseApiError(res: Response): Promise<DriveError> {
  let reason = "";
  let msg = "";
  try {
    const j = (await res.json()) as { error?: { message?: string; errors?: { reason?: string }[]; status?: string } };
    reason = j.error?.errors?.[0]?.reason ?? j.error?.status ?? "";
    msg = (j.error?.message ?? "").replace(/\s+/g, " ").slice(0, 160);
  } catch {
    /* not JSON */
  }
  const s = res.status;
  if (s === 401) {
    token = null;
    return new DriveError("Your Google sign-in expired. Tap Connect and try again.", "auth", s);
  }
  if (s === 404) return new DriveError("That backup is no longer in Google Drive.", "not_found", s);
  if (s === 429 || /ratelimit/i.test(reason)) return new DriveError("Google is limiting requests right now. Wait a minute and try again.", "rate", s);
  if (/storagequota|quotaexceeded/i.test(reason) || /storage quota/i.test(msg)) return new DriveError("Your Google Drive is full. Free some space in Drive, then back up again.", "quota", s);
  if (s === 403 && /accessnotconfigured|servicedisabled|api has not been used|is disabled/i.test(`${reason} ${msg}`)) {
    return new DriveError("The Google Drive API is not enabled for this OAuth client's Google Cloud project. Enable it in the Cloud Console (APIs & Services > Library > Google Drive API).", "api_disabled", s);
  }
  if (s === 403) return new DriveError("Google refused the request (permission). Disconnect, Connect again, and leave the Drive app-data permission on.", "permission", s);
  if (s >= 500) return new DriveError("Google Drive had a temporary problem. Try again in a minute.", "other", s);
  return new DriveError(`Google Drive returned an error (${s}).${msg ? ` ${msg}` : ""}`, "other", s);
}

async function call(url: string, access: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${access}` }, cache: "no-store", referrerPolicy: "no-referrer" });
  } catch {
    throw new DriveError("Could not reach Google Drive. Check your connection and try again.", "network");
  }
  if (!res.ok) throw await parseApiError(res);
  return res;
}

const toFile = (f: { id?: string; name?: string; size?: string; modifiedTime?: string }): DriveFile => ({
  id: String(f.id ?? ""),
  name: String(f.name ?? ""),
  size: Number(f.size ?? 0) || 0,
  modifiedTime: String(f.modifiedTime ?? ""),
});

/** Backups in the app-data folder (khagna-backup-*.json), newest first. */
export async function driveList(access: string): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let page = "";
  for (let i = 0; i < 5; i++) {
    const q = new URLSearchParams({
      spaces: "appDataFolder",
      q: "name contains 'khagna-backup-' and trashed = false",
      orderBy: "modifiedTime desc",
      pageSize: "100",
      fields: "nextPageToken,files(id,name,size,modifiedTime)",
    });
    if (page) q.set("pageToken", page);
    const j = (await (await call(`${API}?${q}`, access)).json()) as { files?: Parameters<typeof toFile>[0][]; nextPageToken?: string };
    for (const f of j.files ?? []) {
      const d = toFile(f);
      if (ID_RE.test(d.id) && NAME_RE.test(d.name)) out.push(d);
    }
    if (!j.nextPageToken) break;
    page = j.nextPageToken;
  }
  return out.sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime));
}

/** Upload text as a new file in the app-data folder. Multipart up to 4 MB, resumable (single request) above. */
export async function driveUpload(access: string, name: string, text: string): Promise<DriveFile> {
  if (!NAME_RE.test(name)) throw new DriveError("Backup file names must look like khagna-backup-....json.", "other");
  const meta = { name, parents: ["appDataFolder"], mimeType: "application/json" };
  const bytes = new TextEncoder().encode(text);
  const fields = "id,name,size,modifiedTime";
  if (bytes.length <= MULTIPART_MAX) {
    const boundary = `khagna${Array.from(globalThis.crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("")}`;
    const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n`, bytes, `\r\n--${boundary}--`]);
    const res = await call(`${UPLOAD}?uploadType=multipart&fields=${fields}`, access, { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body });
    return toFile(await res.json());
  }
  const start = await call(`${UPLOAD}?uploadType=resumable&fields=${fields}`, access, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=UTF-8", "X-Upload-Content-Type": "application/json", "X-Upload-Content-Length": String(bytes.length) },
    body: JSON.stringify(meta),
  });
  const loc = start.headers.get("Location");
  // only follow an upload address on Google's own host with the token Google issued
  if (!loc || !loc.startsWith("https://www.googleapis.com/")) throw new DriveError("Google Drive did not start the upload. Try again.", "other");
  const res = await call(loc, access, { method: "PUT", headers: { "Content-Type": "application/json" }, body: new Blob([bytes]) });
  return toFile(await res.json());
}

/** The text of one backup. */
export async function driveDownload(access: string, id: string): Promise<string> {
  if (!ID_RE.test(id)) throw new DriveError("That backup id is not valid.", "other");
  const res = await call(`${API}/${encodeURIComponent(id)}?alt=media`, access);
  return res.text();
}

export async function driveDelete(access: string, id: string): Promise<void> {
  if (!ID_RE.test(id)) throw new DriveError("That backup id is not valid.", "other");
  await call(`${API}/${encodeURIComponent(id)}`, access, { method: "DELETE" });
}

/** Keep the newest `keep` backups (default 5), delete the rest. Returns how many were deleted. */
export async function pruneOld(access: string, keep = 5): Promise<number> {
  const all = await driveList(access);
  let n = 0;
  for (const f of all.slice(Math.max(1, keep))) {
    await driveDelete(access, f.id);
    n++;
  }
  return n;
}
