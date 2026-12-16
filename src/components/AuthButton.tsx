"use client";
import { useEffect, useRef, useState } from "react";
import { signOut, useSession } from "next-auth/react";
import { clearPrivateLocalData } from "@/lib/local-private";
import Link from "next/link";
import { ChevronDown, CreditCard, LayoutDashboard, LogOut, Settings, Shield, ShoppingBasket, Wallet } from "lucide-react";

const MENU = [
  { href: "/dashboard", Icon: LayoutDashboard, label: "Dashboard", desc: "Comments, stores & crawls" },
  { href: "/wallet", Icon: Wallet, label: "My wallet", desc: "Your cards, offers & spending" },
  { href: "/cards", Icon: CreditCard, label: "Card finder", desc: "Best card for every shop" },
  { href: "/basket", Icon: ShoppingBasket, label: "Basket", desc: "Cheapest split across stores" },
  { href: "/settings", Icon: Settings, label: "Settings", desc: "Location, cards & account" },
];

export default function AuthButton() {
  const { data: session, status } = useSession();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (status === "loading") {
    return <span className="skeleton block h-8 w-20" aria-hidden />;
  }
  if (!session?.user) {
    return (
      <Link href="/signin" className="btn btn-dark btn-sm">
        Sign in
      </Link>
    );
  }
  const u = session.user as { name?: string; image?: string; email?: string };
  const isAdmin = session.user.role === "admin";
  const initial = (u.name || u.email || "?")[0]?.toUpperCase();

  const avatar = (size: string) =>
    u.image ? (
      // eslint-disable-next-line @next/next/no-img-element -- OAuth provider avatar hotlink
      <img src={u.image} alt="" className={`${size} rounded-full border border-line object-cover`} />
    ) : (
      <span className={`${size} grid place-items-center rounded-full bg-brand text-xs font-semibold text-white`}>{initial}</span>
    );

  return (
    <div ref={rootRef} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={u.name || u.email || "Account"}
        className={`flex min-h-11 items-center gap-2 rounded-full border py-1 pl-1.5 pr-3 transition ${open ? "border-brand-line bg-brand-soft" : "border-line bg-white hover:border-line-strong"}`}
      >
        {avatar("h-7 w-7")}
        <span className="hidden max-w-[120px] truncate text-sm font-medium sm:inline">{u.name || u.email}</span>
        <ChevronDown size={14} className={`text-ink-mute transition ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>

      {open && (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-72 overflow-hidden rounded-xl border border-line bg-white shadow-xl">
          <div className="flex items-center gap-3 border-b border-line bg-canvas p-3">
            {avatar("h-10 w-10")}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{u.name || "Khagna user"}</p>
              {u.email && <p className="truncate text-xs text-ink-mute">{u.email}</p>}
            </div>
          </div>
          <div className="p-1.5">
            {MENU.map(({ href, Icon, label, desc }) => (
              <Link
                key={href}
                href={href}
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-canvas"
              >
                <Icon size={18} className="text-ink-mute" aria-hidden />
                <span>
                  <span className="block text-sm font-medium">{label}</span>
                  <span className="block text-xs text-ink-mute">{desc}</span>
                </span>
              </Link>
            ))}
            {isAdmin && (
              <Link
                href="/admin"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex items-center gap-3 rounded-lg px-2.5 py-2 hover:bg-canvas"
              >
                <Shield size={18} className="text-ink-mute" aria-hidden />
                <span>
                  <span className="block text-sm font-medium">Admin</span>
                  <span className="block text-xs text-ink-mute">Users, catalog, crawls & audit log</span>
                </span>
              </Link>
            )}
          </div>
          <div className="border-t border-line p-1.5">
            <button
              role="menuitem"
              onClick={() => { clearPrivateLocalData(); void signOut({ callbackUrl: "/" }); }}
              className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-red-600 hover:bg-red-50"
            >
              <LogOut size={18} aria-hidden />
              <span className="text-sm font-medium">Sign out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
