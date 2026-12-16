"use client";
// Account safety: change password and delete the account with all its data (docs/20 #4).
import { useId, useState } from "react";
import { signOut } from "next-auth/react";
import { Download, KeyRound, Trash2 } from "lucide-react";
import Sheet from "./Sheet";
import { clearPrivateLocalData } from "@/lib/local-private";

async function post(path: string, body: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return (await r.json()) as { ok: boolean; error?: string };
  } catch {
    return { ok: false, error: "Could not reach the server. Check your connection." };
  }
}

export default function AccountSecurity({ email }: { email: string }) {
  const id = useId();
  const [pwOpen, setPwOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [next2, setNext2] = useState("");
  const [delPw, setDelPw] = useState("");
  const [phrase, setPhrase] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");

  function reset() { setCur(""); setNext(""); setNext2(""); setDelPw(""); setPhrase(""); setErr(""); }

  async function changePw() {
    setErr("");
    if (next.length < 8) return setErr("New password must be 8+ characters.");
    if (next !== next2) return setErr("The two new passwords do not match.");
    setBusy(true);
    const r = await post("/api/account/password", { current: cur, next });
    setBusy(false);
    if (!r.ok) return setErr(r.error || "Could not change the password.");
    reset(); setPwOpen(false); setDone("Password changed. Other devices stay signed in until their session ends.");
  }

  async function deleteAccount() {
    setErr("");
    setBusy(true);
    const r = await post("/api/account/delete", { password: delPw, confirm: phrase });
    if (!r.ok) { setBusy(false); return setErr(r.error || "Could not delete the account."); }
    clearPrivateLocalData();
    await signOut({ callbackUrl: "/" });
  }

  return (
    <section className="surface surface-pad lg:col-span-2" aria-labelledby={`${id}-h`}>
      <div className="flex items-start gap-3">
        <span className="icon-tile shrink-0"><KeyRound size={16} aria-hidden /></span>
        <div className="min-w-0">
          <h2 className="section-title" id={`${id}-h`}>Security and data</h2>
          <p className="mt-0.5 text-sm text-ink-mute">Change your password, take your data with you, or delete the account for good.</p>
        </div>
      </div>
      {done && <p className="notice notice-info mt-3" role="status">{done}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="btn btn-secondary btn-sm min-h-11" onClick={() => { reset(); setDone(""); setPwOpen(true); }}>
          <KeyRound size={14} aria-hidden /> Change password
        </button>
        <a className="btn btn-secondary btn-sm min-h-11" href="/api/wallet/export?format=yaml" download>
          <Download size={14} aria-hidden /> Download my data
        </a>
        <button type="button" className="btn btn-danger btn-sm min-h-11" onClick={() => { reset(); setDone(""); setDelOpen(true); }}>
          <Trash2 size={14} aria-hidden /> Delete account
        </button>
      </div>

      <Sheet
        open={pwOpen} onClose={() => setPwOpen(false)} title="Change password" size="sm" dismissible={!busy}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setPwOpen(false)} disabled={busy}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={changePw} disabled={busy || !cur || !next}>{busy ? "Saving…" : "Change password"}</button>
          </div>
        }
      >
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void changePw(); }}>
          <label className="field-label">Current password<input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} className="input" /></label>
          <label className="field-label">New password (8+ characters)<input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className="input" /></label>
          <label className="field-label">Repeat new password<input type="password" autoComplete="new-password" value={next2} onChange={(e) => setNext2(e.target.value)} className="input" /></label>
          {err && <p className="notice notice-error" role="alert">{err}</p>}
        </form>
      </Sheet>

      <Sheet
        open={delOpen} onClose={() => setDelOpen(false)} title="Delete your account?" size="sm" dismissible={!busy}
        description={`This permanently removes ${email} and everything stored about it. It cannot be undone.`}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => setDelOpen(false)} disabled={busy}>Keep my account</button>
            <button type="button" className="btn btn-danger" onClick={deleteAccount} disabled={busy || phrase !== "DELETE MY ACCOUNT"}>{busy ? "Deleting…" : "Delete forever"}</button>
          </div>
        }
      >
        <div className="space-y-3 text-sm">
          <p>Deleted: your wallet, transactions, labels and rules, offers, extras activation, suggestions and flags, and every agent token. Extra benefits you shared stay for others, with no link to you.</p>
          <p>Tip: use <b>Download my data</b> first.</p>
          <label className="field-label">Your password<input type="password" autoComplete="current-password" value={delPw} onChange={(e) => setDelPw(e.target.value)} className="input" /></label>
          <label className="field-label">Type <b>DELETE MY ACCOUNT</b> to confirm<input value={phrase} onChange={(e) => setPhrase(e.target.value)} className="input" autoCapitalize="characters" autoComplete="off" /></label>
          {err && <p className="notice notice-error" role="alert">{err}</p>}
        </div>
      </Sheet>
    </section>
  );
}
