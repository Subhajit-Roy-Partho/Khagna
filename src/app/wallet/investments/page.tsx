import type { Metadata } from "next";
import InvestmentsClient from "./investments-client";

export const metadata: Metadata = { title: "Investments" };

export default function InvestmentsPage() {
  return <InvestmentsClient />;
}
