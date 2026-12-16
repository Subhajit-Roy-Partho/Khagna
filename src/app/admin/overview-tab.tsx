"use client";
import { CreditCard, Database, KeyRound, Package, RefreshCw, Shield, Store, Tag, UserPlus, Users, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import type { AdminStats } from "@/lib/admin-server";
import { api, ErrorNotice, fmtTime, Skeletons, useLoad } from "./ui";

function Tile({ icon, label, value, sub }: { icon: ReactNode; label: string; value: number | string; sub?: string }) {
  return (
    <div className="surface flex items-center gap-3 p-4">
      <span className="icon-tile" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0">
        <p className="tnum text-xl font-semibold leading-6">{typeof value === "number" ? value.toLocaleString() : value}</p>
        <p className="truncate text-xs text-ink-mute">{label}</p>
        {sub && <p className="truncate text-[11px] text-ink-mute">{sub}</p>}
      </div>
    </div>
  );
}

function Bar({ label, n, total }: { label: string; n: number; total: number }) {
  const pct = total ? Math.round((n / total) * 100) : 0;
  const tone = pct >= 90 ? "bg-brand" : pct >= 60 ? "bg-amber-500" : "bg-red-500";
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="tnum text-xs text-ink-mute">
          {n} / {total} ({pct}%)
        </span>
      </div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${label} filled`}>
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function statusBadge(s: string) {
  if (s === "ok") return "badge badge-brand";
  if (s === "blocked" || s === "error" || s === "timeout") return "badge badge-red";
  if (s === "empty" || s === "skipped") return "badge badge-amber";
  return "badge";
}

export default function OverviewTab() {
  const { data, error, loading, reload } = useLoad(() => api<{ stats: AdminStats }>("/api/admin/stats").then((r) => r.stats));
  if (loading && !data)
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <Skeletons rows={3} h="h-20" />
        <Skeletons rows={2} h="h-40" />
      </div>
    );
  if (error && !data) return <ErrorNotice message={error} onRetry={reload} />;
  if (!data) return null;
  const s = data;
  const statuses = Object.entries(s.crawl.byStatus).sort((a, b) => b[1] - a[1]);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {error && <ErrorNotice message={error} onRetry={reload} />}
      <div className="flex justify-end">
        <button className="btn btn-secondary btn-sm" onClick={reload} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} aria-hidden /> Refresh
        </button>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Tile icon={<Users size={18} />} label="Users" value={s.users.total} sub={`${s.users.withPassword} password, ${s.users.oauthOnly} OAuth only`} />
        <Tile icon={<UserPlus size={18} />} label="Joined, last 7 days" value={s.users.last7} sub={`${s.users.last30} in the last 30 days`} />
        <Tile icon={<Shield size={18} />} label="Admins" value={s.users.admins} />
        <Tile icon={<Wallet size={18} />} label="Wallet cards" value={s.wallet.cards} sub={`${s.wallet.usersWithCards} users with a card`} />
        <Tile icon={<CreditCard size={18} />} label="Catalog cards" value={s.catalog.total} sub={`${s.benefits} benefits`} />
        <Tile icon={<Store size={18} />} label="Stores" value={s.stores} />
        <Tile icon={<Package size={18} />} label="Items" value={s.items} />
        <Tile icon={<Tag size={18} />} label="Prices" value={s.prices} />
        <Tile icon={<KeyRound size={18} />} label="Audit entries" value={s.tables.audit_log ?? 0} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="surface surface-pad">
          <h2 className="section-title">Catalog completeness</h2>
          <p className="page-sub">Share of catalog cards with each field filled.</p>
          <div className="mt-4 grid gap-4">
            <Bar label="Customer care number" n={s.catalog.withCustomerCare} total={s.catalog.total} />
            <Bar label="Fraud / lost-card number" n={s.catalog.withFraudNumber} total={s.catalog.total} />
            <Bar label="Apply link" n={s.catalog.withApplyUrl} total={s.catalog.total} />
            <Bar label="Bank website" n={s.catalog.withBankWebsite} total={s.catalog.total} />
            <Bar label="Card image" n={s.catalog.withImage} total={s.catalog.total} />
          </div>
        </div>

        <div className="surface surface-pad">
          <h2 className="section-title">Crawl health</h2>
          <p className="page-sub">
            Last {s.crawl.last50} runs. Latest started: {fmtTime(s.crawl.latestAt)}.
          </p>
          {statuses.length === 0 ? (
            <p className="mt-4 text-sm text-ink-mute">No crawl runs recorded yet. Use the Crawl tab to start one.</p>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              {statuses.map(([k, n]) => (
                <span key={k} className={statusBadge(k)}>
                  {k}: <span className="tnum">{n}</span>
                </span>
              ))}
            </div>
          )}
          <h3 className="eyebrow mt-6 flex items-center gap-1.5">
            <Database size={12} aria-hidden /> Rows per table
          </h3>
          <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
            {Object.entries(s.tables).map(([t, n]) => (
              <div key={t} className="flex justify-between gap-2 border-b border-line py-1">
                <dt className="truncate text-ink-mute">{t}</dt>
                <dd className="tnum font-medium">{n.toLocaleString()}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}
