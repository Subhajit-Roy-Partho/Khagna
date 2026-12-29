import type { Metadata } from "next";
import { notFound } from "next/navigation";
import AccountClient from "./account-client";

export const metadata: Metadata = { title: "Bank account" };

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const n = Number((await params).id);
  if (!Number.isInteger(n) || n < 1) notFound();
  return <AccountClient id={n} />;
}
