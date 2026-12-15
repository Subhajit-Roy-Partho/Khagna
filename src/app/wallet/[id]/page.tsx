import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CardClient from "./card-client";

export const metadata: Metadata = { title: "Wallet card" };

export default async function WalletCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1) notFound();
  return <CardClient id={n} />;
}
