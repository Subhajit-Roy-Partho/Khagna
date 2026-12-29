import type { Metadata } from "next";
import Link from "next/link";
import ScanReader from "@/components/ai/ScanReader";

export const metadata: Metadata = { title: "Scan a page or screenshot" };

export default function AiImportPage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <header>
        <h1 className="page-title">Scan a page or screenshot</h1>
        <p className="page-sub">Paste a bank page, or add a screenshot, PDF or saved page. An AI model reads your cards and accounts; you review everything before it is saved.</p>
        <p className="mt-1 text-[13px]"><Link href="/wallet/import" className="inline-flex min-h-11 items-center font-semibold text-brand-strong underline">Have CSV, OFX or QIF files? Drop them here instead</Link></p>
      </header>
      <ScanReader />
    </div>
  );
}
