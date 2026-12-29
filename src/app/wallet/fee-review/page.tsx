import type { Metadata } from "next";
import FeeReviewClient from "./fee-review-client";

export const metadata: Metadata = { title: "Annual-fee review" };

export default function FeeReviewPage() {
  return <FeeReviewClient />;
}
