"use client";
import { ChevronDown } from "lucide-react";
import type { RowIssue } from "@/lib/txn-types";

/** How many unreadable rows are listed; the rest are counted only. */
export const SKIPPED_LIST_LIMIT = 50;

/** Collapsed summary of rows the importer could not read, expandable to where (line / transaction) and why. */
export default function SkippedRows({ issues, skipped }: { issues: RowIssue[]; skipped: number }) {
  if (skipped <= 0) return null;
  const shown = issues.slice(0, SKIPPED_LIST_LIMIT);
  const hidden = Math.max(0, skipped - shown.length);
  return (
    <details className="group rounded-xl border border-line bg-canvas px-3 group-open:pb-3">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium">
        <span>{skipped.toLocaleString("en-US")} unreadable row{skipped === 1 ? "" : "s"} skipped: show where and why</span>
        <ChevronDown size={16} aria-hidden className="shrink-0 text-ink-mute transition-transform group-open:rotate-180" />
      </summary>
      <ol className="mt-1 divide-y divide-line text-sm">
        {shown.map((x, i) => (
          <li key={`${x.at}-${i}`} className="flex flex-wrap gap-x-2 py-1.5">
            <span className="tnum shrink-0 font-semibold">{x.at.replace(/^./, (c) => c.toUpperCase())}</span>
            <span className="min-w-0 break-words text-ink-soft">{x.reason}</span>
          </li>
        ))}
      </ol>
      {hidden > 0 && <p className="mt-1 text-xs text-ink-mute">Showing the first {shown.length}. {hidden.toLocaleString("en-US")} more not listed.</p>}
      <p className="mt-1 text-xs text-ink-mute">Fix these rows in the file, or add them by hand, then import again. Rows that were read are not affected.</p>
    </details>
  );
}
