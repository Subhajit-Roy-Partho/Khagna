# 12 — Design system & PWA

## Design system (`src/app/globals.css`)

Tailwind v4 `@theme inline` tokens plus an `@layer components` class set. One neutral (slate) scale and one
accent (emerald, `--color-brand`). Font: Inter via `next/font/google`. Icons: `lucide-react`.

Component classes: `surface`, `btn` (`btn-primary|dark|ghost|danger`, `btn-sm`), `input`, `chip`, `segmented`,
`badge-*`, `notice`, `icon-tile`, `skeleton`, `tnum` (tabular numbers), `nav-link`. Prefer these over ad-hoc
utility strings so pages stay consistent.

The old three.js hero (`Hero3D`, `Reveal`) and its dependencies (`three`, `@react-three/*`) were removed;
the home page is a server component (category launcher → `/cards?cat=…`, popular store chips → `/cards?store=…`).

## Mobile rules

- `viewport-fit=cover`, safe-area padding for the notch / home indicator, `themeColor` `#059669`.
- Bottom tab bar (`MobileNav`) on `< md`: Home, Stores, Basket, Cards, Wallet. It is rendered **outside** the
  sticky header (a `backdrop-filter` ancestor breaks `position: fixed`). Dashboard stays in the desktop nav and
  the account menu.
- Inputs use 16 px font on iOS (prevents zoom-on-focus); coarse-pointer targets are at least 44 px.
- Sheets (wallet) sit above the tab bar (`z-[60]`).
- `/cards` grid uses `grid-cols-[minmax(0,1fr)]` so chip rows cannot widen the page.

## PWA

| Piece | File |
|---|---|
| Manifest | `src/app/manifest.ts` (standalone, shortcuts to Cards / Wallet / Basket) |
| Icons | `public/icons/*` (192, 512, maskable, apple-touch, shortcut) rendered from the gull mark |
| Service worker | `public/sw.js` |
| Client | `src/components/PwaClient.tsx` (registers SW in production only, offline banner, update toast, install prompt after 25 s, iOS "Add to Home Screen" hint) |
| Offline page | `src/app/offline/page.tsx` |
| Headers | `next.config.ts`: `/sw.js` is `no-cache` with `Service-Worker-Allowed: /`; `/icons/*` cached |

Service-worker strategy: navigations network-first with a 4 s timeout, falling back to the cached page, then
`/offline`; `_next/static` cache-first; cacheable GET APIs network-first (the cached fallback response carries
`x-khagna-cache: 1`). It never touches non-GET requests, `/api/auth/*`, `/api/upload` or `_rsc`. Wallet data is
therefore readable offline but never written offline.

## Build quirk (read this)

`next build` with Turbopack fails with *"leaves the filesystem root"* / `Expected workStore to be initialized`
when `.next` is a **symlink** to another disk (as on the author's machine, `.next -> /mnt/Sege/...`).
Use a real `.next` directory. If Turbopack still fails, `next build --webpack` (what CI runs) works.
