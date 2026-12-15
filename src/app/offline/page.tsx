import type { Metadata } from "next";
import { WifiOff } from "lucide-react";
import OfflineActions from "./actions";

export const metadata: Metadata = { title: "Offline" };

export default function OfflinePage() {
  return (
    <div className="mx-auto grid max-w-md place-items-center gap-4 py-16 text-center">
      <span className="icon-tile !h-12 !w-12"><WifiOff size={22} aria-hidden /></span>
      <h1 className="page-title">You&apos;re offline</h1>
      <p className="page-sub !mt-0">
        Khagna can&apos;t reach the network. Pages and card rates you opened recently are still available, and this page
        will reload on its own when you&apos;re back online.
      </p>
      <OfflineActions />
    </div>
  );
}
