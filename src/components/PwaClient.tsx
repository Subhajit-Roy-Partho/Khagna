"use client";
import { useCallback, useEffect, useState } from "react";
import { Download, RefreshCw, Share, WifiOff, X } from "lucide-react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const DISMISS_KEY = "khagna:install-dismissed";
const DISMISS_DAYS = 14;

function isStandalone(): boolean {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}
function dismissedRecently(): boolean {
  try {
    const t = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return Date.now() - t < DISMISS_DAYS * 86400_000;
  } catch {
    return false;
  }
}

/** Registers the service worker, shows offline / update / install UI. Rendered once in the root layout. */
export default function PwaClient() {
  const [online, setOnline] = useState(true);
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null);
  const [installEvt, setInstallEvt] = useState<InstallEvent | null>(null);
  const [iosHint, setIosHint] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  // service worker (production only: in dev it would cache stale chunks)
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let reloading = false;
    const onControllerChange = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) setWaiting(reg.waiting);
        reg.addEventListener("updatefound", () => {
          const nw = reg.installing;
          nw?.addEventListener("statechange", () => {
            if (nw.state === "installed" && navigator.serviceWorker.controller) setWaiting(nw);
          });
        });
      })
      .catch(() => {});
    return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  }, []);

  // install prompt: wait a bit so it never interrupts the first task
  useEffect(() => {
    if (isStandalone() || dismissedRecently()) return;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvt(e as InstallEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    const onInstalled = () => setInstallEvt(null);
    window.addEventListener("appinstalled", onInstalled);
    const ua = navigator.userAgent;
    const ios = /iphone|ipad|ipod/i.test(ua) && !/crios|fxios/i.test(ua);
    const t = setTimeout(() => {
      setHidden(false);
      if (ios) setIosHint(true);
    }, 25_000);
    return () => {
      clearTimeout(t);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const dismiss = useCallback(() => {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* ignore */ }
    setInstallEvt(null);
    setIosHint(false);
  }, []);

  async function install() {
    if (!installEvt) return;
    await installEvt.prompt();
    const { outcome } = await installEvt.userChoice;
    if (outcome === "dismissed") dismiss();
    setInstallEvt(null);
  }

  const showInstall = !hidden && (installEvt || iosHint);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-50 mx-auto grid max-w-md gap-2 px-3 md:bottom-4 md:left-auto md:right-4 md:mx-0">
      {!online && (
        <div role="status" className="pointer-events-auto flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 shadow-lg">
          <WifiOff size={16} aria-hidden /> You&apos;re offline. Showing saved data where available.
        </div>
      )}
      {waiting && (
        <div role="status" className="pointer-events-auto flex items-center justify-between gap-3 rounded-xl border border-line bg-white px-3 py-2.5 text-sm shadow-lg">
          <span className="flex items-center gap-2"><RefreshCw size={16} className="text-brand" aria-hidden /> A new version is ready.</span>
          <button className="btn btn-primary btn-sm" onClick={() => waiting.postMessage("SKIP_WAITING")}>Update</button>
        </div>
      )}
      {showInstall && (
        <div role="dialog" aria-label="Install Khagna" className="pointer-events-auto flex items-start gap-3 rounded-xl border border-line bg-white p-3 text-sm shadow-xl">
          <span className="icon-tile shrink-0"><Download size={18} aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Install Khagna</p>
            {installEvt ? (
              <p className="text-ink-mute">Open it from your home screen, full screen and works offline.</p>
            ) : (
              <p className="text-ink-mute">
                Tap <Share size={14} className="mx-0.5 inline -translate-y-px" aria-label="Share" /> then <b>Add to Home Screen</b>.
              </p>
            )}
            {installEvt && (
              <div className="mt-2 flex gap-2">
                <button className="btn btn-primary btn-sm" onClick={install}>Install</button>
                <button className="btn btn-ghost btn-sm" onClick={dismiss}>Not now</button>
              </div>
            )}
          </div>
          <button aria-label="Dismiss" onClick={dismiss} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ink-mute hover:bg-canvas"><X size={16} aria-hidden /></button>
        </div>
      )}
    </div>
  );
}
