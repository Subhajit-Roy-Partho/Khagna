"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Inbox, Loader2, RefreshCw } from "lucide-react";

/** fetch JSON; throws Error(message) for non-2xx or { ok:false } (also for HTML error pages / timeouts). */
export async function api<T = Record<string, unknown>>(url: string, init?: RequestInit & { json?: unknown }): Promise<T & { ok: true }> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(url, {
    ...rest,
    headers: json !== undefined ? { "Content-Type": "application/json", ...(rest.headers ?? {}) } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
    cache: "no-store",
  });
  const text = await res.text();
  let j: { ok?: boolean; error?: string } | null = null;
  try {
    j = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  if (!j) throw new Error(res.ok ? "Unexpected response from the server." : `Request failed (HTTP ${res.status}). It may have timed out; check the Crawl tab or the audit log.`);
  if (!res.ok || j.ok === false) throw new Error(j.error || `Request failed (HTTP ${res.status}).`);
  return j as T & { ok: true };
}

export function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** "2026-12-14 09:30:00" (UTC, SQLite) -> local date/time string. */
export function fmtTime(s: string): string {
  if (!s) return "never";
  const d = new Date(s.includes("T") ? s : `${s.replace(" ", "T")}Z`);
  return isNaN(d.getTime()) ? s : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

export function Skeletons({ rows = 4, h = "h-16" }: { rows?: number; h?: string }) {
  return (
    <div className="grid gap-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={`skeleton w-full ${h}`} />
      ))}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="surface surface-pad flex flex-col items-center text-center">
      <span className="icon-tile" aria-hidden>
        <Inbox size={18} />
      </span>
      <p className="section-title mt-3">{title}</p>
      {children && <div className="page-sub">{children}</div>}
    </div>
  );
}

export function ErrorNotice({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="notice notice-error flex flex-wrap items-center justify-between gap-2" role="alert">
      <span className="flex items-start gap-2">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
        <span>{message}</span>
      </span>
      {onRetry && (
        <button className="btn btn-secondary btn-sm" onClick={onRetry}>
          <RefreshCw size={14} aria-hidden /> Retry
        </button>
      )}
    </div>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return <Loader2 size={14} className={`animate-spin ${className}`} aria-hidden />;
}

/**
 * Modal confirm. `typed` makes the user type an exact string (e.g. an email)
 * before the confirm button enables. `children` can hold extra options.
 */
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  danger,
  typed,
  busy,
  error,
  disabled,
  onConfirm,
  onCancel,
  children,
}: {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  typed?: string;
  busy?: boolean;
  error?: string;
  disabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const [text, setText] = useState("");
  const firstRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    (typed ? inputRef.current : firstRef.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [typed, busy, onCancel]);
  const ok = !busy && !disabled && (!typed || text.trim().toLowerCase() === typed.toLowerCase());
  return (
    <div className="fixed inset-0 z-[60] grid place-items-end bg-ink/40 p-3 sm:place-items-center" onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="surface w-full max-w-md p-5 shadow-xl">
        <h2 className="section-title">{title}</h2>
        <div className="mt-2 text-sm text-ink-soft">{body}</div>
        {children && <div className="mt-3">{children}</div>}
        {typed && (
          <label className="mt-3 block">
            <span className="field-label">
              Type <span className="font-mono text-ink">{typed}</span> to confirm
            </span>
            <input ref={inputRef} className="input" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          </label>
        )}
        {error && (
          <p className="notice notice-error mt-3" role="alert">
            {error}
          </p>
        )}
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button ref={firstRef} className="btn btn-secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button className={`btn ${danger ? "btn-primary !bg-red-600 hover:!bg-red-700" : "btn-primary"}`} onClick={onConfirm} disabled={!ok}>
            {busy && <Spinner />} {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Small hook: load on mount and again on reload(). `fn` must not depend on
 * changing props/state (every caller passes a constant fetch).
 */
export function useLoad<T>(fn: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let alive = true;
    fn()
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError("");
      })
      .catch((e) => alive && setError(errMsg(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fn is a constant fetch; re-run only on reload()
  }, [nonce]);
  return {
    data,
    error,
    loading,
    reload: () => {
      setLoading(true);
      setNonce((n) => n + 1);
    },
  };
}
