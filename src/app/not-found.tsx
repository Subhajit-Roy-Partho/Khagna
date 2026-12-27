import Link from "next/link";
import { SearchX } from "lucide-react";

export default function NotFound() {
  return (
    <div className="surface surface-pad mx-auto flex max-w-md flex-col items-center text-center">
      <span className="icon-tile h-12 w-12" aria-hidden><SearchX size={22} /></span>
      <h1 className="section-title mt-3">Page not found</h1>
      <p className="page-sub max-w-xs">That page does not exist, or the card was removed.</p>
      <div className="mt-4 flex gap-2">
        <Link href="/cards" className="btn btn-primary">Find a card</Link>
        <Link href="/wallet" className="btn btn-secondary">My wallet</Link>
      </div>
    </div>
  );
}
