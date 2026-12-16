"use client";
// The catalog sign-up offer text (what the issuer advertises) with its source link and check date.
import { ExternalLink } from "lucide-react";
import type { CardRow } from "@/lib/card-match";
import { fmtDate, webHref } from "./wallet-utils";

export const catalogReward = (c: Pick<CardRow, "signup_amount" | "signup_type">) =>
  c.signup_amount ? `${Number(c.signup_amount).toLocaleString("en-US")} ${c.signup_type ?? ""}`.trim() : "";

export default function CatalogBonusText({ c }: { c: Pick<CardRow, "signup_text" | "signup_conditions" | "signup_checked" | "signup_source"> }) {
  const src = webHref(c.signup_source ?? "");
  const text = c.signup_text ?? "";
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1 text-sm">
      <p className="font-semibold text-ink">{text}</p>
      {c.signup_conditions && <p className="text-[13px] text-ink-soft">{c.signup_conditions}</p>}
      <p className="text-[12px] text-ink-mute">
        {c.signup_checked ? `Checked ${fmtDate(c.signup_checked)}. ` : ""}Verify on the issuer page.
        {src && (
          <> <a href={src} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand-strong underline">Source <ExternalLink size={11} aria-hidden /></a></>
        )}
      </p>
    </div>
  );
}
