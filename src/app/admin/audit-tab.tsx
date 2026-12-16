"use client";
import { RefreshCw } from "lucide-react";
import type { AuditRow } from "@/lib/admin-server";
import { api, Empty, ErrorNotice, fmtTime, Skeletons, useLoad } from "./ui";

export default function AuditTab() {
  const { data, error, loading, reload } = useLoad(() => api<{ entries: AuditRow[] }>("/api/admin/audit?limit=100").then((r) => r.entries));
  const rows = data ?? [];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="section-title">Audit log</h2>
          <p className="page-sub">The 100 most recent admin actions, newest first.</p>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={reload} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} aria-hidden /> Refresh
        </button>
      </div>
      {error && <ErrorNotice message={error} onRetry={reload} />}
      {loading && !data ? (
        <Skeletons rows={6} h="h-14" />
      ) : rows.length === 0 && !error ? (
        <Empty title="No admin actions recorded yet">Role changes, deletions, seeds and crawls will appear here.</Empty>
      ) : (
        <ul className="surface divide-y divide-line">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:gap-4">
              <span className="badge badge-blue w-fit shrink-0 font-mono">{r.action}</span>
              <div className="min-w-0 flex-1 text-sm">
                <p className="break-words">
                  <span className="font-medium">{r.actor_email}</span>
                  {r.target && <span className="text-ink-soft"> on {r.target}</span>}
                </p>
                {r.detail && <p className="break-words text-xs text-ink-mute">{r.detail}</p>}
              </div>
              <time className="shrink-0 text-xs text-ink-mute">{fmtTime(r.created_at)}</time>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
