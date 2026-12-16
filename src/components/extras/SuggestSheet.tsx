"use client";
// "Suggest a change / flag" sheet shared by extras, benefit rows, the sign-up bonus and community offers.
// Writes need an account: signed-out users get the usual sign-in prompt instead of the form.
import { useId, useState } from "react";
import { Check } from "lucide-react";
import { useSession } from "next-auth/react";
import Sheet from "@/components/wallet/Sheet";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import { api } from "@/components/wallet/wallet-utils";
import type { SuggestKind, SuggestTarget } from "./types";

export const SUGGEST_KINDS: { id: SuggestKind; label: string; help: string }[] = [
  { id: "wrong", label: "Wrong info", help: "A number, date or detail is incorrect." },
  { id: "expired", label: "Expired", help: "This has ended or no longer works." },
  { id: "remove", label: "Please remove", help: "It should not be listed at all." },
  { id: "change", label: "Change", help: "Suggest a better value or date." },
  { id: "other", label: "Other", help: "Anything else the admins should know." },
];
const DATE_TARGETS: SuggestTarget[] = ["extra", "signup", "offer"];
const MAX_MESSAGE = 1000;

export default function SuggestSheet({
  open,
  onClose,
  targetType,
  targetId,
  label,
  defaultKind = "wrong",
}: {
  open: boolean;
  onClose: () => void;
  targetType: SuggestTarget;
  targetId: number | null;
  /** short name of the thing being flagged, shown in the header */
  label: string;
  defaultKind?: SuggestKind;
}) {
  const { status } = useSession();
  const uid = useId();
  const [kind, setKind] = useState<SuggestKind>(defaultKind);
  const [message, setMessage] = useState("");
  const [expiry, setExpiry] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ flags: number | null } | null>(null);

  const askDate = DATE_TARGETS.includes(targetType) && (kind === "change" || kind === "expired");
  const needsText = kind === "wrong" || kind === "change" || kind === "other";
  const text = message.trim();
  const valid = (!needsText || text.length > 0) && message.length <= MAX_MESSAGE && !(askDate && expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    const fallback = kind === "expired" ? "Reported as expired." : kind === "remove" ? "Please remove this." : "";
    const body: Record<string, unknown> = { target_type: targetType, kind, message: text || fallback };
    if (targetId !== null) body.target_id = targetId;
    if (askDate && expiry) body.proposed = { expires_on: expiry };
    const r = await api<{ flagged?: number }>("/api/suggestions", { method: "POST", body });
    setBusy(false);
    if (r.ok) setDone({ flags: typeof r.data.flagged === "number" ? r.data.flagged : null });
    else setError(r.error);
  }

  const signedOut = status === "unauthenticated";
  const title = done ? "Sent" : "Suggest a change / flag";

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      description={done ? undefined : label}
      size="sm"
      dismissible={!busy}
      footer={
        done ? (
          <div className="flex justify-end"><button type="button" className="btn btn-primary" onClick={onClose}>Done</button></div>
        ) : signedOut ? undefined : (
          <div className="flex gap-2 sm:justify-end">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
            <button type="submit" form={`${uid}-form`} className="btn btn-primary flex-1 sm:flex-none" disabled={!valid || busy}>{busy ? "Sending…" : "Send"}</button>
          </div>
        )
      }
    >
      {done ? (
        <div className="grid grid-cols-[minmax(0,1fr)] justify-items-center gap-2 py-4 text-center" role="status">
          <span className="icon-tile h-12 w-12" aria-hidden><Check size={22} /></span>
          <p className="section-title">
            {done.flags !== null ? `Thanks — ${done.flags} ${done.flags === 1 ? "person" : "people"} flagged this` : "Thanks — we will take a look"}
          </p>
          <p className="page-sub max-w-xs">Admins review every suggestion. You can send another note any time; it updates your earlier one.</p>
        </div>
      ) : signedOut ? (
        <SignInPrompt text="Sign in to flag something or suggest a change. It takes a few seconds." />
      ) : (
        <form id={`${uid}-form`} onSubmit={submit} className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <fieldset className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
            <legend className="field-label mb-1">What is wrong?</legend>
            {SUGGEST_KINDS.map((k) => (
              <label
                key={k.id}
                className={`flex min-h-[44px] cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm ${kind === k.id ? "border-brand bg-brand-soft" : "border-line bg-white"}`}
              >
                <input type="radio" name={`${uid}-kind`} value={k.id} checked={kind === k.id} onChange={() => setKind(k.id)} className="mt-1 h-4 w-4 shrink-0 accent-emerald-600" />
                <span className="min-w-0">
                  <span className="block font-semibold text-ink">{k.label}</span>
                  <span className="block text-[12px] text-ink-mute">{k.help}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <label className="block">
            <span className="field-label">Message{needsText ? "" : " (optional)"}</span>
            <textarea
              className="input"
              rows={3}
              value={message}
              maxLength={MAX_MESSAGE}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="What should we know? Do not include card numbers or personal details."
              required={needsText}
            />
            <span className="mt-1 block text-right text-[11.5px] text-ink-mute tnum">{message.length}/{MAX_MESSAGE}</span>
          </label>
          {askDate && (
            <label className="block">
              <span className="field-label">New expiry date (optional)</span>
              <input type="date" className="input" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
              <span className="mt-1 block text-[11.5px] leading-snug text-ink-mute">If you know the real end date, enter it. Admins decide whether to apply it.</span>
            </label>
          )}
          {error && <p role="alert" className="notice notice-error">{error}</p>}
        </form>
      )}
    </Sheet>
  );
}
