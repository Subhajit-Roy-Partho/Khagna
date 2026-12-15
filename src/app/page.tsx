import Link from "next/link";
import {
  ArrowRight, BadgeCheck, CreditCard, Fuel, Globe, Pill, Plane, ShoppingBasket, ShoppingCart, Smartphone, Store, Utensils, WifiOff,
  type LucideIcon,
} from "lucide-react";

const LAUNCH: { cat: string; label: string; Icon: LucideIcon }[] = [
  { cat: "grocery", label: "Groceries", Icon: ShoppingCart },
  { cat: "dining", label: "Dining", Icon: Utensils },
  { cat: "fuel", label: "Gas & EV", Icon: Fuel },
  { cat: "travel", label: "Travel", Icon: Plane },
  { cat: "online", label: "Online", Icon: Globe },
  { cat: "pharmacy", label: "Drugstore", Icon: Pill },
];

const POPULAR = [
  ["costco", "Costco"], ["target", "Target"], ["walmart", "Walmart"], ["frys", "Fry's"],
  ["whole-foods", "Whole Foods"], ["amazon-fresh", "Amazon"], ["coffee", "Coffee"], ["delta", "Delta"],
];

const FEATURES: { Icon: LucideIcon; title: string; desc: string; href: string; cta: string }[] = [
  { Icon: CreditCard, title: "Card finder", desc: "Pick a store or category and see which card pays the most there, with the yearly value after fees.", href: "/cards", cta: "Find my card" },
  { Icon: Store, title: "Store prices", desc: "The same item across nearby stores and online, normalised to your unit, with distance and stock.", href: "/stores", cta: "Compare stores" },
  { Icon: ShoppingBasket, title: "Basket optimizer", desc: "List several items and get the cheapest store mix, weighing travel against savings.", href: "/basket", cta: "Plan a trip" },
];

const STEPS = [
  ["1", "Choose where you pay", "A category, a store, or just search. No account needed."],
  ["2", "See the best card", "Every catalogued card is ranked by what it earns at that merchant."],
  ["3", "Pay and keep the reward", "Mark the cards you own and Khagna shows the best one in your wallet."],
];

export default function Home() {
  return (
    <div className="grid gap-10 md:gap-14">
      {/* ---------- HERO ---------- */}
      <section className="hero-grid -mx-4 rounded-none border-b border-line px-4 pb-10 pt-4 md:mx-0 md:rounded-2xl md:border md:bg-white md:px-10 md:py-14">
        <div className="grid items-center gap-8 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <span className="badge badge-brand">Price and card intelligence</span>
            <h1 className="mt-4 text-[2rem] font-bold leading-[1.1] tracking-tight text-ink md:text-5xl">
              Pay less at the shelf.<br className="hidden sm:block" /> Earn more at the register.
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-ink-soft">
              Khagna compares grocery prices across local stores and online, then tells you which credit card earns the most
              for the exact place you&apos;re paying.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/cards" className="btn btn-primary h-11 px-5">Find the best card <ArrowRight size={16} aria-hidden /></Link>
              <Link href="/stores" className="btn btn-secondary h-11 px-5">Compare store prices</Link>
            </div>
            <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-mute">
              <li className="flex items-center gap-1.5"><BadgeCheck size={16} className="text-brand" aria-hidden /> Free, no sign-up to browse</li>
              <li className="flex items-center gap-1.5"><Smartphone size={16} className="text-brand" aria-hidden /> Installable on your phone</li>
              <li className="flex items-center gap-1.5"><WifiOff size={16} className="text-brand" aria-hidden /> Works offline</li>
            </ul>
          </div>

          {/* quick launcher into the card finder */}
          <div className="surface surface-pad shadow-md">
            <p className="section-title">Where are you paying?</p>
            <p className="page-sub">Tap one to see the best card.</p>
            <div className="mt-4 grid grid-cols-3 gap-2.5">
              {LAUNCH.map(({ cat, label, Icon }) => (
                <Link
                  key={cat} href={`/cards?cat=${cat}`}
                  className="flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-xl border border-line bg-white text-[13px] font-medium text-ink-soft transition hover:border-brand hover:bg-brand-soft hover:text-brand-strong"
                >
                  <Icon size={22} aria-hidden />
                  {label}
                </Link>
              ))}
            </div>
            <p className="eyebrow mt-5">Popular stores</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {POPULAR.map(([id, name]) => (
                <Link key={id} href={`/cards?store=${id}`} className="chip">{name}</Link>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ---------- FEATURES ---------- */}
      <section aria-labelledby="features" className="grid gap-4">
        <h2 id="features" className="sr-only">What Khagna does</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {FEATURES.map(({ Icon, title, desc, href, cta }) => (
            <Link key={title} href={href} className="surface surface-pad surface-hover group flex flex-col">
              <span className="icon-tile"><Icon size={18} aria-hidden /></span>
              <h3 className="mt-4 text-base font-semibold">{title}</h3>
              <p className="mt-1.5 flex-1 text-sm leading-relaxed text-ink-soft">{desc}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-brand-strong">
                {cta} <ArrowRight size={15} className="transition group-hover:translate-x-0.5" aria-hidden />
              </span>
            </Link>
          ))}
        </div>
      </section>

      {/* ---------- HOW IT WORKS ---------- */}
      <section aria-labelledby="how" className="surface surface-pad md:p-8">
        <h2 id="how" className="section-title">How it works</h2>
        <ol className="mt-5 grid gap-6 md:grid-cols-3">
          {STEPS.map(([n, t, d]) => (
            <li key={n} className="flex gap-3">
              <span className="tnum grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink text-xs font-semibold text-white">{n}</span>
              <div>
                <h3 className="text-sm font-semibold">{t}</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">{d}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
