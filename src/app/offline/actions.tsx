"use client";
import { useEffect } from "react";
import Link from "next/link";

export default function OfflineActions() {
  useEffect(() => {
    const back = () => window.location.reload();
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, []);
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <button className="btn btn-primary" onClick={() => window.location.reload()}>Try again</button>
      <Link href="/cards" className="btn btn-secondary">Open card finder</Link>
    </div>
  );
}
