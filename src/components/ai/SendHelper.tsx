"use client";
// "Send to Khagna": two ways the USER copies a page from their own browser. Khagna never signs in anywhere.
import { useState } from "react";
import { BOOKMARKLET } from "@/lib/ai/page-text";

export default function SendHelper() {
  const [copied, setCopied] = useState(false);
  return (
    <details className="rounded-lg border border-line bg-canvas px-3 py-1 text-[13px] text-ink-soft" data-testid="send-helper">
      <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink">Send to Khagna: copy a page from your bank&apos;s website</summary>
      <div className="grid gap-3 pb-3">
        <div>
          <h3 className="font-semibold text-ink">Select all and copy</h3>
          <ol className="mt-1 list-decimal space-y-1 pl-5">
            <li>Sign in to your bank yourself, in your own browser. Open the page you want (overview, account or card).</li>
            <li>Press Ctrl+A then Ctrl+C (Mac: ⌘A then ⌘C). On a phone: long press, Select all, Copy.</li>
            <li>Come back here and paste into the text box.</li>
          </ol>
        </div>
        <div>
          <h3 className="font-semibold text-ink">Or add a bookmarklet (computer)</h3>
          <p className="mt-1">Drag the button to your bookmarks bar, or copy it and use it as the address of a new bookmark. Clicking it on a page copies that page&apos;s visible text. It sends nothing anywhere. Some bank pages block bookmarklets; use select all there.</p>
          <p className="mt-2 flex flex-wrap items-center gap-2">
            {/* React refuses javascript: links in markup, so the address is set on the element */}
            <a ref={(el) => el?.setAttribute("href", BOOKMARKLET)} className="btn btn-secondary btn-sm cursor-grab" onClick={(e) => e.preventDefault()}>Send to Khagna</a>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void navigator.clipboard?.writeText(BOOKMARKLET).then(() => setCopied(true))}>{copied ? "Copied" : "Copy bookmarklet"}</button>
          </p>
        </div>
        <p>Khagna never asks for your bank password and never signs in to a bank. Some banks&apos; terms restrict automated tools inside your account; copying a page yourself is your own action.</p>
      </div>
    </details>
  );
}
