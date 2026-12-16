import type { Metadata } from "next";
import CardFinder from "./finder";

export const metadata: Metadata = { title: "Card finder" };

export default async function CardsPage({
  searchParams,
}: {
  searchParams: Promise<{ store?: string; cat?: string }>;
}) {
  const { store, cat } = await searchParams;
  return <CardFinder initialStore={store} initialCat={cat} />;
}
