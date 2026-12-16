"use client";
import { useState } from "react";
import { Play, RefreshCw } from "lucide-react";
import { api, ConfirmDialog, Empty, errMsg, ErrorNotice, fmtTime, Skeletons, Spinner, useLoad } from "./ui";

type Run = {
  id: number;
  retailer: string;
  query: string;
  status: string;
  items_found: number;
  prices_upserted: number;
  started_at: string;
  error: string;
};
type Summary = {
  retailers: string[];
  queries: string[];
  attempts: { status: string }[];
  storesUpserted: number;
  itemsUpserted: number;
  pricesUpserted: number;
  dryRun: boolean;
  elapsedMs?: number;
};

const RETAILERS = ["frys", "target", "walmart", "samsclub", "costco"];

function badge(s: string) {
  if (s === "ok") return "badge badge-brand";
  if (s === "blocked" || s === "error" || s === "timeout") return "badge badge-red";
  if (s === "empty" || s === "skipped") return "badge badge-amber";
  return "badge";
}

export default function CrawlTab() {
  const { data, error, loading, reload } = useLoad(() => api<{ runs: Run[] }>("/api/crawl").then((r) => r.runs));
  const [ask, setAsk] = useState(false);
  const [running, setRunning] = useState(false);
  const [runErr, setRunErr] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);

  async function run() {
    setRunning(true);
    setRunErr("");
    try {
      const r = await api<Summary>("/api/crawl", { method: "POST", json: { retailers: RETAILERS, limit: 3 } });
      setSummary(r);
      setAsk(false);
      reload();
    } catch (e) {
      setRunErr(errMsg(e));
    } finally {
      setRunning(false);
    }
  }

  const counts: Record<string, number> = {};
  for (const a of summary?.attempts ?? []) counts[a.status] = (counts[a.status] ?? 0) + 1;
  const runs = data ?? [];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="surface surface-pad flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="section-title">Run crawl now</h2>
          <p className="page-sub">Crawls {RETAILERS.join(", ")} (3 results per query) and upserts prices. Can take several minutes and uses search credits.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setAsk(true)} disabled={running}>
          {running ? <Spinner /> : <Play size={16} aria-hidden />} Run crawl now
        </button>
      </div>

      {summary && (
        <div className="notice notice-info" role="status">
          <p className="font-semibold">Crawl finished{summary.elapsedMs ? ` in ${Math.round(summary.elapsedMs / 1000)} s` : ""}.</p>
          <p className="mt-1">
            {summary.pricesUpserted} price(s), {summary.itemsUpserted} item(s), {summary.storesUpserted} store(s) upserted across {summary.attempts.length} attempt(s)
            {Object.keys(counts).length > 0 && <> ({Object.entries(counts).map(([k, n]) => `${k}: ${n}`).join(", ")})</>}.
          </p>
        </div>
      )}
      {error && <ErrorNotice message={error} onRetry={reload} />}

      <div className="flex items-center justify-between">
        <h2 className="section-title">Recent crawl runs</h2>
        <button className="btn btn-ghost btn-sm" onClick={reload} disabled={loading}>
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} aria-hidden /> Refresh
        </button>
      </div>

      {loading && !data ? (
        <Skeletons rows={5} h="h-14" />
      ) : runs.length === 0 && !error ? (
        <Empty title="No crawl runs yet">Run a crawl to see its results here.</Empty>
      ) : (
        <>
          <ul className="grid gap-2 md:hidden">
            {runs.map((r) => (
              <li key={r.id} className="surface p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">
                    {r.retailer}
                    <span className="font-normal text-ink-mute"> · {r.query || "(seed)"}</span>
                  </p>
                  <span className={badge(r.status)}>{r.status}</span>
                </div>
                <p className="mt-1 text-xs text-ink-mute">
                  {fmtTime(r.started_at)} · <span className="tnum">{r.items_found}</span> found · <span className="tnum">{r.prices_upserted}</span> upserted
                </p>
                {r.error && <p className="mt-1 break-words text-xs text-red-700">{r.error.slice(0, 160)}</p>}
              </li>
            ))}
          </ul>
          <div className="surface hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-canvas text-xs text-ink-mute">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Started</th>
                  <th className="px-4 py-2.5 font-semibold">Retailer</th>
                  <th className="px-4 py-2.5 font-semibold">Query</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Found</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Upserted</th>
                  <th className="px-4 py-2.5 font-semibold">Error</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((r) => (
                  <tr key={r.id} className="border-b border-line last:border-0">
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-mute">{fmtTime(r.started_at)}</td>
                    <td className="px-4 py-2.5 font-medium">{r.retailer}</td>
                    <td className="px-4 py-2.5">{r.query || "(seed)"}</td>
                    <td className="px-4 py-2.5">
                      <span className={badge(r.status)}>{r.status}</span>
                    </td>
                    <td className="tnum px-4 py-2.5 text-right">{r.items_found}</td>
                    <td className="tnum px-4 py-2.5 text-right">{r.prices_upserted}</td>
                    <td className="max-w-xs truncate px-4 py-2.5 text-xs text-red-700" title={r.error}>
                      {r.error}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {ask && (
        <ConfirmDialog
          title="Run a crawl now?"
          body="This fetches live retailer pages and writes shared price data. The request stays open until the crawl finishes (up to about 4 minutes). Keep this page open."
          confirmLabel={running ? "Crawling..." : "Run crawl"}
          busy={running}
          error={runErr}
          onConfirm={run}
          onCancel={() => {
            setAsk(false);
            setRunErr("");
          }}
        />
      )}
    </div>
  );
}
