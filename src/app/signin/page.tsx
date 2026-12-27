"use client";
import { useEffect, useState } from "react";
import { getProviders, signIn } from "next-auth/react";
import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { Globe, LogIn } from "lucide-react";

const AUTH_ERROR_HELP: Record<string, string> = {
  Configuration:
    "Auth is misconfigured on the server (usually a missing NEXTAUTH_SECRET or OAuth keys). Email sign-up still works once the secret is set — tell the admin to check Vercel env vars.",
  OAuthSignin: "Could not start the OAuth flow. The provider may not be configured.",
  OAuthCallback: "OAuth callback failed — check the provider's redirect URI.",
  AccessDenied: "Access denied by the provider.",
  Verification: "Verification failed. Try again.",
};

/** Where to go after signing in: a same-site path from ?callbackUrl=, else the wallet. */
function landingPath(): string {
  try {
    const raw = new URLSearchParams(window.location.search).get("callbackUrl") ?? "";
    // same-site relative paths only ("//evil.com" and "/\\evil.com" are not)
    if (/^\/(?![/\\])/.test(raw) && !raw.startsWith("/signin")) return raw;
  } catch {}
  return "/wallet";
}

export default function SignInPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Surface NextAuth errors (we set pages.error = "/signin", so
  // /api/auth/error redirects land here with ?error=...). Lazy initializer —
  // not an effect — to satisfy react-hooks/set-state-in-effect.
  const [msg, setMsg] = useState(() => {
    try {
      if (typeof window === "undefined") return "";
      const err = new URLSearchParams(window.location.search).get("error");
      return err ? (AUTH_ERROR_HELP[err] ?? `Sign-in error: ${err}`) : "";
    } catch {
      return "";
    }
  });
  const [busy, setBusy] = useState(false);
  const [oauth, setOauth] = useState<{ github: boolean; google: boolean } | null>(null);

  useEffect(() => {
    // Only show OAuth buttons for providers the server actually configured.
    // (Unconfigured ones used to redirect to /api/auth/error?error=Configuration.)
    (async () => {
      try {
        const p = await getProviders();
        setOauth({
          github: Boolean(p?.github),
          google: Boolean(p?.google),
        });
      } catch {
        setOauth({ github: false, google: false });
      }
    })();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      if (mode === "up") {
        const r = await fetch("/api/auth/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, email, password }),
        });
        const j = await r.json();
        if (!j.ok) {
          setMsg(j.error || "Registration failed.");
          return;
        }
      }
      const res = await signIn("credentials", { email, password, callbackUrl: landingPath(), redirect: false });
      if (res?.error) setMsg("Invalid email or password.");
      else router.push(landingPath());
    } finally {
      setBusy(false);
    }
  }

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="surface surface-pad mx-auto w-full max-w-md md:p-7">
      <div className="flex flex-col items-center text-center">
        <span className="grid h-10 w-10 place-items-center rounded-lg bg-brand text-lg font-bold text-white" aria-hidden="true">
          খ
        </span>
        <h1 className="page-title mt-3">Sign in to Khagna</h1>
        <p className="page-sub">Only signed-in users can correct prices, comment, or add stores &amp; cards.</p>
      </div>

      {oauth === null ? (
        <div className="mt-5 rounded-lg border border-line bg-canvas p-3 text-center text-xs text-ink-soft">Checking sign-in options…</div>
      ) : oauth.github || oauth.google ? (
        <div className="mt-5 grid gap-2">
          {oauth.github && (
            <button type="button" onClick={() => signIn("github", { callbackUrl: landingPath() })} className="btn btn-secondary w-full">
              <LogIn size={16} aria-hidden />
              Continue with GitHub
            </button>
          )}
          {oauth.google && (
            <button type="button" onClick={() => signIn("google", { callbackUrl: landingPath() })} className="btn btn-secondary w-full">
              <Globe size={16} aria-hidden />
              Continue with Google
            </button>
          )}
        </div>
      ) : (
        <p className="notice mt-5 text-xs">
          Social sign-in isn&apos;t configured on this deployment — use email below.
        </p>
      )}

      <div className="my-5 flex items-center gap-2 text-xs text-ink-soft">
        <span className="h-px flex-1 bg-line" /> or with email <span className="h-px flex-1 bg-line" />
      </div>

      <div className="segmented mb-4 grid w-full grid-cols-2">
        {(["in", "up"] as const).map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>
            {m === "in" ? "Sign in" : "Create account"}
          </button>
        ))}
      </div>

      <form onSubmit={submit} className="grid gap-3">
        {mode === "up" && (
          <label className="field-label">
            Display name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Display name" className="input" autoComplete="name" />
          </label>
        )}
        <label className="field-label">
          Email
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" type="email" required className="input" autoComplete="email" />
        </label>
        <label className="field-label">
          Password
          <input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (8+ chars)" type="password" required minLength={8} className="input" autoComplete={mode === "in" ? "current-password" : "new-password"} />
        </label>
        <button disabled={busy} className="btn btn-primary mt-1 w-full">
          {busy
            ? mode === "in"
              ? "Signing in…"
              : "Creating account…"
            : mode === "in"
              ? "Sign in with email"
              : "Create account & sign in"}
        </button>
      </form>
      {msg && <p className="notice notice-error mt-4" role="alert">{msg}</p>}
    </motion.div>
  );
}
