"use client";
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, KeyRound, Search, Shield, ShieldOff, Trash2 } from "lucide-react";
import type { AdminUserRow } from "@/lib/admin-server";
import { api, ConfirmDialog, Empty, errMsg, ErrorNotice, fmtTime, Skeletons } from "./ui";

const PAGE = 25;

type Pending = { kind: "role" | "delete"; user: AdminUserRow } | null;

function Avatar({ u }: { u: AdminUserRow }) {
  return u.image ? (
    // eslint-disable-next-line @next/next/no-img-element -- OAuth provider avatar hotlink
    <img src={u.image} alt="" className="h-9 w-9 shrink-0 rounded-full border border-line object-cover" />
  ) : (
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand text-xs font-semibold text-white" aria-hidden>
      {(u.name || u.email)[0]?.toUpperCase()}
    </span>
  );
}

export default function UsersTab({ me }: { me: string }) {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState(""); // debounced
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<{ users: AdminUserRow[]; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [flash, setFlash] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [dlgError, setDlgError] = useState("");

  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams({ q: query, limit: String(PAGE), offset: String(offset) });
      setData(await api<{ users: AdminUserRow[]; total: number }>(`/api/admin/users?${sp}`));
      setError("");
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setLoading(false);
    }
  }, [query, offset]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on filter/page change
    void load();
  }, [load]);

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    setDlgError("");
    try {
      if (pending.kind === "role") {
        const role = pending.user.role === "admin" ? "user" : "admin";
        await api("/api/admin/users", { method: "PATCH", json: { email: pending.user.email, role } });
        setFlash(`${pending.user.email} is now ${role === "admin" ? "an admin" : "a regular user"}.`);
      } else {
        const r = await api<{ removed: { cards: number } }>("/api/admin/users", { method: "DELETE", json: { email: pending.user.email } });
        setFlash(`Deleted ${pending.user.email} and ${r.removed.cards} wallet card(s).`);
      }
      setPending(null);
      await load();
    } catch (e) {
      setDlgError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const users = data?.users ?? [];
  const total = data?.total ?? 0;

  const actions = (u: AdminUserRow) => (
    <div className="flex flex-wrap gap-2">
      <button className="btn btn-secondary btn-sm" onClick={() => setPending({ kind: "role", user: u })}>
        {u.role === "admin" ? <ShieldOff size={14} aria-hidden /> : <Shield size={14} aria-hidden />}
        {u.role === "admin" ? "Remove admin" : "Make admin"}
      </button>
      <button className="btn btn-danger btn-sm" onClick={() => setPending({ kind: "delete", user: u })} disabled={u.email.toLowerCase() === me} title={u.email.toLowerCase() === me ? "You cannot delete yourself" : undefined}>
        <Trash2 size={14} aria-hidden /> Delete
      </button>
    </div>
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="block w-full sm:max-w-sm">
          <span className="field-label">Search users</span>
          <span className="relative block">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 mt-[3px] -translate-y-1/2 text-ink-mute" aria-hidden />
            <input className="input !pl-9" type="search" placeholder="Name or email" value={q} onChange={(e) => setQ(e.target.value)} />
          </span>
        </label>
        <p className="tnum text-sm text-ink-mute" aria-live="polite">
          {total.toLocaleString()} user{total === 1 ? "" : "s"}
        </p>
      </div>

      {flash && (
        <p className="notice notice-info" role="status">
          {flash}
        </p>
      )}
      {error && <ErrorNotice message={error} onRetry={load} />}

      {loading && !data ? (
        <Skeletons rows={5} />
      ) : users.length === 0 && !error ? (
        <Empty title={query ? "No users match that search" : "No users yet"}>{query ? "Try a different name or email." : "Users appear here after they sign up."}</Empty>
      ) : (
        <>
          {/* mobile: cards */}
          <ul className={`grid gap-3 md:hidden ${loading ? "opacity-60" : ""}`}>
            {users.map((u) => (
              <li key={u.id} className="surface p-4">
                <div className="flex items-center gap-3">
                  <Avatar u={u} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{u.name || "(no name)"}</p>
                    <p className="truncate text-xs text-ink-mute">{u.email}</p>
                  </div>
                  <span className={`badge ml-auto ${u.role === "admin" ? "badge-brand" : ""}`}>{u.role}</span>
                </div>
                <p className="mt-2 text-xs text-ink-mute">
                  Joined {fmtTime(u.created_at)} · <span className="tnum">{u.cards}</span> wallet card{u.cards === 1 ? "" : "s"} ·{" "}
                  {u.hasPassword ? (
                    <span className="inline-flex items-center gap-1">
                      <KeyRound size={11} aria-hidden /> password
                    </span>
                  ) : (
                    "OAuth"
                  )}
                </p>
                <div className="mt-3">{actions(u)}</div>
              </li>
            ))}
          </ul>

          {/* desktop: table */}
          <div className={`surface hidden overflow-x-auto md:block ${loading ? "opacity-60" : ""}`}>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-canvas text-xs text-ink-mute">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">User</th>
                  <th className="px-4 py-2.5 font-semibold">Role</th>
                  <th className="px-4 py-2.5 font-semibold">Sign-in</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Cards</th>
                  <th className="px-4 py-2.5 font-semibold">Joined</th>
                  <th className="px-4 py-2.5 font-semibold">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-line last:border-0">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar u={u} />
                        <div className="min-w-0">
                          <p className="truncate font-medium">{u.name || "(no name)"}</p>
                          <p className="truncate text-xs text-ink-mute">{u.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`badge ${u.role === "admin" ? "badge-brand" : ""}`}>{u.role}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-mute">{u.hasPassword ? "Password" : "OAuth"}</td>
                    <td className="tnum px-4 py-3 text-right">{u.cards}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-ink-mute">{fmtTime(u.created_at)}</td>
                    <td className="px-4 py-3">{actions(u)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {total > PAGE && (
            <div className="flex items-center justify-between">
              <button className="btn btn-secondary btn-sm" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE))}>
                <ChevronLeft size={14} aria-hidden /> Previous
              </button>
              <span className="tnum text-xs text-ink-mute">
                {offset + 1}-{Math.min(offset + PAGE, total)} of {total}
              </span>
              <button className="btn btn-secondary btn-sm" disabled={offset + PAGE >= total || loading} onClick={() => setOffset(offset + PAGE)}>
                Next <ChevronRight size={14} aria-hidden />
              </button>
            </div>
          )}
        </>
      )}

      {pending?.kind === "role" && (
        <ConfirmDialog
          title={pending.user.role === "admin" ? "Remove admin role?" : "Make this user an admin?"}
          body={
            pending.user.role === "admin" ? (
              <>
                <b>{pending.user.email}</b> will lose access to this panel and to catalog and crawl writes. The last remaining admin cannot be demoted.
              </>
            ) : (
              <>
                <b>{pending.user.email}</b> will be able to manage users, edit the shared card catalog, seed data and run crawls.
              </>
            )
          }
          confirmLabel={pending.user.role === "admin" ? "Remove admin" : "Make admin"}
          danger={pending.user.role === "admin"}
          busy={busy}
          error={dlgError}
          onConfirm={confirm}
          onCancel={() => {
            setPending(null);
            setDlgError("");
          }}
        />
      )}
      {pending?.kind === "delete" && (
        <ConfirmDialog
          title="Delete this user?"
          body={
            <>
              This permanently deletes <b>{pending.user.email}</b> and all of their wallet data ({pending.user.cards} card{pending.user.cards === 1 ? "" : "s"} with benefits, offers and transactions). This cannot be undone.
            </>
          }
          typed={pending.user.email}
          confirmLabel="Delete user"
          danger
          busy={busy}
          error={dlgError}
          onConfirm={confirm}
          onCancel={() => {
            setPending(null);
            setDlgError("");
          }}
        />
      )}
    </div>
  );
}
