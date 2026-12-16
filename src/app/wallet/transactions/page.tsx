import type { Metadata } from "next";
import TransactionsClient from "@/components/transactions/TransactionsClient";

export const metadata: Metadata = { title: "Transactions" };

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

// searchParams is a Promise in this Next.js version
export default async function TransactionsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  return (
    <TransactionsClient
      initial={{
        card: one(sp.card), category: one(sp.category), label: one(sp.label), q: one(sp.q), from: one(sp.from), to: one(sp.to),
        range: one(sp.range), review: one(sp.review), excluded: one(sp.excluded), min: one(sp.min), max: one(sp.max),
      }}
    />
  );
}
