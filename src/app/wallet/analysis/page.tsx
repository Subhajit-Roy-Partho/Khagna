import type { Metadata } from "next";
import AnalysisClient from "@/components/transactions/AnalysisClient";

export const metadata: Metadata = { title: "Spending analysis" };

export default function AnalysisPage() {
  return <AnalysisClient />;
}
