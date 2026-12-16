import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Khagna — Best price & best card",
    short_name: "Khagna",
    description: "Compare grocery prices across local stores and find the best credit card for every purchase.",
    start_url: "/?source=pwa",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f7f8fa",
    theme_color: "#059669",
    lang: "en-US",
    dir: "ltr",
    categories: ["finance", "shopping", "utilities"],
    // richer install dialog on Android / desktop Chrome
    screenshots: [
      { src: "/screenshots/home.png", sizes: "824x1784", type: "image/png", form_factor: "narrow", label: "Compare prices and pick the right card" },
      { src: "/screenshots/cards.png", sizes: "824x1784", type: "image/png", form_factor: "narrow", label: "Card finder for any store or category" },
      { src: "/screenshots/wallet.png", sizes: "824x1784", type: "image/png", form_factor: "narrow", label: "Your wallet, offers and sign-up bonuses" },
      { src: "/screenshots/desktop-cards.png", sizes: "1280x800", type: "image/png", form_factor: "wide", label: "Card finder on desktop" },
    ],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Card finder", short_name: "Cards", url: "/cards?source=shortcut", icons: [{ src: "/icons/shortcut-96.png", sizes: "96x96", type: "image/png" }] },
      { name: "Compare stores", short_name: "Stores", url: "/stores?source=shortcut", icons: [{ src: "/icons/shortcut-96.png", sizes: "96x96", type: "image/png" }] },
      { name: "Cheat sheet", short_name: "Cheat sheet", url: "/wallet/cheatsheet?source=shortcut", icons: [{ src: "/icons/shortcut-96.png", sizes: "96x96", type: "image/png" }] },
      { name: "Basket optimizer", short_name: "Basket", url: "/basket?source=shortcut", icons: [{ src: "/icons/shortcut-96.png", sizes: "96x96", type: "image/png" }] },
    ],
  };
}
