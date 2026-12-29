"use client";
import AccountSecurity from "@/components/wallet/AccountSecurity";
import { useState } from "react";
import { motion } from "framer-motion";
import { signOut, useSession } from "next-auth/react";
import { clearPrivateLocalData } from "@/lib/local-private";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Bot, CreditCard, LogIn, LogOut, MapPin, RotateCcw, ScanText, Trash2, User } from "lucide-react";
import { CITIES, CITY_COORDS } from "@/lib/units";
import { loadLoc, saveLoc, clearLoc } from "@/lib/location-pref";
import { getOwned, getOwnedOnly, setOwnedOnly } from "@/lib/owned-cards";

export default function SettingsPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  function readLoc() {
    try {
      return loadLoc();
    } catch {
      return { lat: 33.4255, lng: -111.94, city: "Tempe" };
    }
  }
  const [city, setCity] = useState(() => readLoc().city);
  const [lat, setLat] = useState(() => String(readLoc().lat));
  const [lng, setLng] = useState(() => String(readLoc().lng));
  const [ownedCount, setOwnedCount] = useState(() => {
    try {
      return getOwned().length;
    } catch {
      return 0;
    }
  });
  const [ownedOnly, setOwnedOnlyState] = useState(() => {
    try {
      return getOwnedOnly();
    } catch {
      return true;
    }
  });
  const [msg, setMsg] = useState("");

  function flash(text: string) {
    setMsg(text);
    setTimeout(() => setMsg(""), 2500);
  }

  function pickCity(name: string) {
    setCity(name);
    const c = CITY_COORDS[name];
    if (c) {
      setLat(String(c.lat));
      setLng(String(c.lng));
    }
  }

  function saveLocation() {
    const la = parseFloat(lat);
    const ln = parseFloat(lng);
    if (!isFinite(la) || !isFinite(ln)) {
      flash("Enter valid numbers for lat/lng.");
      return;
    }
    saveLoc({ lat: la, lng: ln, city });
    flash("Default location saved ✓");
  }

  function resetLocation() {
    clearLoc();
    pickCity("Tempe");
    flash("Location reset to Tempe.");
  }

  function clearOwned() {
    try {
      localStorage.removeItem("khagna:owned");
    } catch {
      /* ignore */
    }
    setOwnedCount(0);
    flash("My-cards list cleared.");
  }

  function flipOwnedOnly(v: boolean) {
    setOwnedOnly(v);
    setOwnedOnlyState(v);
  }

  if (status === "loading") {
    return (
      <div className="grid gap-6" role="status" aria-live="polite">
        <div className="grid gap-2">
          <div className="skeleton h-8 w-36" aria-hidden />
          <div className="skeleton h-4 w-64 max-w-full" aria-hidden />
        </div>
        <div className="surface surface-pad grid gap-3">
          <div className="skeleton h-5 w-32" aria-hidden />
          <div className="skeleton h-12 w-12 rounded-full" aria-hidden />
          <span className="sr-only">Loading…</span>
        </div>
      </div>
    );
  }
  const u = session?.user as { name?: string; image?: string; email?: string } | undefined;

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="grid gap-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">Settings</h1>
          <p className="page-sub">Manage your account, default location, and owned-card preferences.</p>
        </div>
      </div>

      {msg && (
        <div role="status" className={`notice ${msg.startsWith("Enter valid") ? "notice-error" : "notice-info"}`}>{msg}</div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="surface surface-pad lg:col-span-2">
          <div className="flex items-start gap-3">
            <span className="icon-tile shrink-0"><User size={16} aria-hidden /></span>
            <div className="min-w-0">
              <h2 className="section-title">Account</h2>
              <p className="mt-0.5 text-sm text-ink-mute">Profile and session for the account signed in on this browser.</p>
            </div>
          </div>

          {u ? (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              {u.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- OAuth provider avatar hotlink
                <img src={u.image} alt="" className="h-12 w-12 rounded-full border border-line object-cover" />
              ) : (
                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand text-lg font-semibold text-white" aria-hidden="true">
                  {(u.name || u.email || "?")[0]?.toUpperCase()}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-ink">{u.name || "Khagna user"}</p>
                {u.email && <p className="truncate text-sm text-ink-mute">{u.email}</p>}
              </div>
              <button
                onClick={() => { clearPrivateLocalData(); void signOut({ callbackUrl: "/" }); }}
                className="btn btn-danger btn-sm"
              >
                <LogOut size={14} aria-hidden /> Sign out
              </button>
            </div>
          ) : (
            <div className="notice mt-4 flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 text-sm">
                You&apos;re browsing as a guest. Sign in to correct prices, comment, and add stores &amp; cards.
              </p>
              <button onClick={() => router.push("/signin")} className="btn btn-secondary btn-sm">
                <LogIn size={14} aria-hidden /> Sign in
              </button>
            </div>
          )}
        </section>

        {u?.email && <AccountSecurity email={u.email} />}

        <section className="surface surface-pad">
          <div className="flex items-start gap-3">
            <span className="icon-tile shrink-0"><MapPin size={16} aria-hidden /></span>
            <div className="min-w-0">
              <h2 className="section-title">Default location</h2>
              <p className="mt-0.5 text-sm text-ink-mute">Used by /stores for distance + map. Stored on this device only.</p>
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="settings-city" className="field-label">City</label>
              <select id="settings-city" value={city} onChange={(e) => pickCity(e.target.value)} className="input">
                {CITIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="settings-lat" className="field-label">Latitude</label>
              <input id="settings-lat" value={lat} onChange={(e) => setLat(e.target.value)} inputMode="decimal" className="input tnum" />
            </div>
            <div>
              <label htmlFor="settings-lng" className="field-label">Longitude</label>
              <input id="settings-lng" value={lng} onChange={(e) => setLng(e.target.value)} inputMode="decimal" className="input tnum" />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button onClick={resetLocation} className="btn btn-secondary">
              <RotateCcw size={14} aria-hidden /> Reset to Tempe
            </button>
            <button onClick={saveLocation} className="btn btn-primary">Save default</button>
          </div>
        </section>

        <section className="surface surface-pad">
          <div className="flex items-start gap-3">
            <span className="icon-tile shrink-0"><CreditCard size={16} aria-hidden /></span>
            <div className="min-w-0">
              <h2 className="section-title">My cards</h2>
              <p className="mt-0.5 text-sm text-ink-mute">Per-device list, managed from the /cards page.</p>
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="badge badge-brand tnum">{ownedCount} marked mine</span>
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-ink-soft">
                <input type="checkbox" checked={ownedOnly} onChange={(e) => flipOwnedOnly(e.target.checked)} className="h-4 w-4 accent-brand" />
                Only my cards
              </label>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button onClick={clearOwned} className="btn btn-danger btn-sm">
                <Trash2 size={14} aria-hidden /> Clear
              </button>
              <Link href="/cards" className="btn btn-secondary btn-sm">
                Manage <ArrowRight size={14} aria-hidden />
              </Link>
            </div>
          </div>
        </section>

        {u && (
          <section className="surface surface-pad lg:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="icon-tile shrink-0"><Bot size={16} aria-hidden /></span>
                <div className="min-w-0">
                  <h2 className="section-title">Agent access</h2>
                  <p className="mt-0.5 text-sm text-ink-mute">Let an AI assistant or script read or update your wallet, with scopes, expiry and an approval inbox.</p>
                </div>
              </div>
              <Link href="/settings/agents" className="btn btn-secondary btn-sm">
                Manage <ArrowRight size={14} aria-hidden />
              </Link>
            </div>
          </section>
        )}
        {session?.user && (
          <section className="surface surface-pad" aria-label="AI reader and backup">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <span className="icon-tile shrink-0"><ScanText size={16} aria-hidden /></span>
                <div className="min-w-0">
                  <h2 className="section-title">Statement reader &amp; backup</h2>
                  <p className="mt-0.5 text-sm text-ink-mute">Import bank files, scan pages and screenshots, and back up your data to a file or your Google Drive.</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link href="/wallet/import" className="btn btn-secondary btn-sm">Import files <ArrowRight size={14} aria-hidden /></Link>
                <Link href="/wallet/ai-import" className="btn btn-secondary btn-sm">AI reader <ArrowRight size={14} aria-hidden /></Link>
                <Link href="/settings/backup" className="btn btn-secondary btn-sm">Backup <ArrowRight size={14} aria-hidden /></Link>
              </div>
            </div>
          </section>
        )}
      </div>
    </motion.div>
  );
}
