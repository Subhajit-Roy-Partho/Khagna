import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/require-user";
import { rateLimited, RelayError } from "@/lib/ai/relay";
import { chatFor } from "@/lib/ai/request";
import { readJsonBody } from "@/lib/txn-http";
import { analyzeStored } from "@/lib/import/analyze-server";
import { summaryFacts, SUMMARY_PROMPT } from "@/lib/import/narrate";
import { parseIdList } from "@/lib/import/ids";
import { TxnBadRequest } from "@/lib/txn-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST {cards:[ids], accounts:[ids], builtin:true | provider, model, apiKey} -> a short text about the totals.
// SESSION ONLY. The model gets aggregates only and writes words, never numbers of its own.
export async function POST(req: NextRequest) {
  try {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    if (rateLimited(auth.user.email)) return NextResponse.json({ ok: false, error: "Too many requests. Wait a few minutes." }, { status: 429 });
    const b = await readJsonBody(req, 10_000);
    const a = await analyzeStored(auth.user.email, parseIdList(b.cards), parseIdList(b.accounts));
    if (!a.transactions) return NextResponse.json({ ok: false, error: "There is nothing to summarise yet." }, { status: 400 });
    const r = await chatFor(auth.user.email, b, { system: SUMMARY_PROMPT, prompt: JSON.stringify(summaryFacts(a)), images: [], maxTokens: 4000 });
    const summary = r.text.trim().slice(0, 1500);
    if (!summary) return NextResponse.json({ ok: false, error: "The model returned nothing. Try again." }, { status: 502 });
    return NextResponse.json({ ok: true, summary });
  } catch (e) {
    if (e instanceof RelayError || e instanceof TxnBadRequest) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error("[upload.narrate] unexpected error");
    return NextResponse.json({ ok: false, error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
