import type { Metadata, Viewport } from "next";
import Link from "next/link";
import Script from "next/script";
import Providers from "@/components/Providers";
import AuthButton from "@/components/AuthButton";
import { DesktopNav, MobileNav } from "@/components/NavLinks";
import Logo from "@/components/Logo";
import PwaClient from "@/components/PwaClient";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

const GA_ID = "G-35HJ7KPD22";

export const metadata: Metadata = {
  title: { default: "Khagna — Best price & best card", template: "%s · Khagna" },
  description: "Compare grocery prices across local stores + find the best credit card for every purchase.",
  applicationName: "Khagna",
  appleWebApp: { capable: true, title: "Khagna", statusBarStyle: "default" },
  formatDetection: { telephone: false },
  icons: { apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#059669",
};

function Nav() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-white/85 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex min-h-11 items-center gap-2.5" aria-label="Khagna home">
            <Logo />
            <span className="text-[17px] font-semibold tracking-tight">Khagna</span>
          </Link>
          <DesktopNav />
        </div>
        <AuthButton />
      </div>
    </header>
  );
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`h-full ${inter.variable}`}>
      <head>
        {/* Google tag (gtag.js) */}
        <Script async src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`} strategy="afterInteractive" />
        <Script id="gtag-init" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GA_ID}');`}
        </Script>
      </head>
      <body className="min-h-full flex flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
        <Providers>
        <Nav />
        <MobileNav />
        <PwaClient />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
        <footer className="mt-10 border-t border-line bg-white py-6">
          <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 text-xs text-ink-mute md:flex-row md:items-center md:justify-between">
            <p>
              <span className="font-semibold text-ink-soft">Khagna</span> · Compare prices. Pay with the right card.
            </p>
            <p>Reward rates and prices change — verify with the issuer or store before you buy.</p>
          </div>
        </footer>
        </Providers>
      </body>
    </html>
  );
}
