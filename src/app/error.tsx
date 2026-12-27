"use client";
import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle } from "lucide-react";

export default function ErrorBoundary({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="surface surface-pad mx-auto flex max-w-md flex-col items-center text-center" role="alert">
      <span className="icon-tile h-12 w-12" aria-hidden><AlertTriangle size={22} /></span>
      <h1 className="section-title mt-3">Something went wrong</h1>
      <p className="page-sub max-w-xs">This page hit an unexpected error. Your saved data is not affected.</p>
      <div className="mt-4 flex gap-2">
        <button type="button" className="btn btn-primary" onClick={() => retry()}>Try again</button>
        <Link href="/" className="btn btn-secondary">Home</Link>
      </div>
    </div>
  );
}
