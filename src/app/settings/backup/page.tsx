"use client";
// Settings > Backup & restore (docs/26).
import Link from "next/link";
import { useSession } from "next-auth/react";
import { ArrowLeft } from "lucide-react";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import BackupPanel from "@/components/backup/BackupPanel";

export default function BackupPage() {
  const { status } = useSession();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="page-header">
        <div>
          <Link href="/settings" className="mb-1 inline-flex min-h-11 items-center gap-1 text-[13px] font-medium text-brand-strong hover:underline"><ArrowLeft size={13} aria-hidden /> Settings</Link>
          <h1 className="page-title">Backup &amp; restore</h1>
          <p className="page-sub">Keep a copy of your wallet on your own device or in your own Google Drive, and bring it back when you need it.</p>
        </div>
      </div>
      {status === "loading" ? (
        <div className="skeleton h-40" aria-busy="true" />
      ) : status === "unauthenticated" ? (
        <SignInPrompt text="Sign in to back up and restore your wallet." />
      ) : (
        <BackupPanel />
      )}
    </div>
  );
}
