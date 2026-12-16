import type { Metadata } from "next";
import { parseCompareIds } from "@/lib/compare";
import CompareClient from "./compare-client";

export const metadata: Metadata = { title: "Compare cards" };

export default async function ComparePage({
  searchParams,
}: {
  searchParams: Promise<{ ids?: string | string[] }>;
}) {
  const { ids } = await searchParams;
  const parsed = parseCompareIds(ids);
  return <CompareClient initialIds={parsed.ids} invalid={parsed.invalid} truncated={parsed.truncated} />;
}
