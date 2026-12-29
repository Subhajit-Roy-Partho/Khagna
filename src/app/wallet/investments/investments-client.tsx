"use client";
import { useSession } from "next-auth/react";
import SignInPrompt from "@/components/wallet/SignInPrompt";
import InvestmentsHeader from "@/components/investments/Header";
import InvestmentsView from "@/components/investments/InvestmentsView";

export default function InvestmentsClient() {
  const { status } = useSession();
  if (status === "loading") {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4" aria-busy="true" aria-label="Loading">
        <InvestmentsHeader />
        <div className="skeleton h-24" />
        <div className="skeleton h-24" />
      </div>
    );
  }
  if (status === "unauthenticated") {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <InvestmentsHeader />
        <SignInPrompt text="Sign in to track your investments, recurring buys and what they are worth." />
      </div>
    );
  }
  return <InvestmentsView />;
}
