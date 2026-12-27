"use client";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** Pages that hold personal financial data: no analytics there. */
const PRIVATE_PREFIXES = ["/wallet", "/settings", "/admin", "/dashboard"];

export default function Analytics({ id }: { id: string }) {
  const path = usePathname() || "/";
  const priv = PRIVATE_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));
  useEffect(() => {
    // switch the tag off while on a private page (it may have loaded on an earlier public page)
    (window as unknown as Record<string, boolean>)[`ga-disable-${id}`] = priv;
  }, [priv, id]);
  if (priv) return null;
  return (
    <>
      <Script async src={`https://www.googletagmanager.com/gtag/js?id=${id}`} strategy="afterInteractive" />
      <Script id="gtag-init" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${id}');`}
      </Script>
    </>
  );
}
