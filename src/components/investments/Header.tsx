"use client";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";

/** Page heading shared by every state of the investments screen. */
export default function InvestmentsHeader({ children }: { children?: React.ReactNode }) {
  return (
    <div className="page-header">
      <div className="min-w-0">
        <Link href="/wallet" className="-ml-2 inline-flex min-h-11 items-center gap-1 px-2 text-[13px] font-medium text-ink-mute hover:text-ink">
          <ChevronLeft size={15} aria-hidden /> Wallet
        </Link>
        <h1 className="page-title">Investments</h1>
        <p className="page-sub">Track what you hold, what you put in, and the recurring buys you have set up.</p>
      </div>
      {children}
    </div>
  );
}
