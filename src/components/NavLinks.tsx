"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useUrgentDot } from "@/components/wallet/deadlines-client";
import { CreditCard, LayoutDashboard, Home, ShoppingBasket, Store, Wallet } from "lucide-react";

const LINKS = [
  { href: "/", label: "Home", Icon: Home },
  { href: "/stores", label: "Stores", Icon: Store },
  { href: "/basket", label: "Basket", Icon: ShoppingBasket },
  { href: "/cards", label: "Cards", Icon: CreditCard },
  { href: "/wallet", label: "Wallet", Icon: Wallet },
  { href: "/dashboard", label: "Dashboard", Icon: LayoutDashboard, desktopOnly: true },
];
const MOBILE_LINKS = LINKS.filter((l) => !("desktopOnly" in l && l.desktopOnly));

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

/** Red dot on the Wallet link when something is overdue or due within a week (signed-in users only). */
function useWalletDot(): boolean {
  const { data } = useSession();
  return useUrgentDot(data?.user?.email);
}

function Dot() {
  return <span data-testid="wallet-dot" className="absolute -top-0.5 -right-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-red-500" aria-hidden />;
}

export function DesktopNav() {
  const pathname = usePathname();
  const dot = useWalletDot();
  return (
    <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} className="nav-link" aria-current={isActive(pathname, l.href) ? "page" : undefined}>
          <span className="relative">
            {l.label}
            {dot && l.href === "/wallet" && <Dot />}
          </span>
          {dot && l.href === "/wallet" && <span className="sr-only"> (something is due soon)</span>}
        </Link>
      ))}
    </nav>
  );
}

export function MobileNav() {
  const pathname = usePathname();
  const dot = useWalletDot();
  return (
    <nav
      aria-label="Primary mobile"
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      {MOBILE_LINKS.map(({ href, label, Icon }) => {
        const active = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${active ? "text-brand" : "text-ink-mute"}`}
          >
            <span className="relative">
              <Icon size={20} strokeWidth={active ? 2.25 : 1.75} aria-hidden />
              {dot && href === "/wallet" && <Dot />}
            </span>
            {label}
            {dot && href === "/wallet" && <span className="sr-only"> (something is due soon)</span>}
          </Link>
        );
      })}
    </nav>
  );
}
