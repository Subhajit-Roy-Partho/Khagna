import type { Metadata } from "next";
import UpcomingClient from "./upcoming-client";

export const metadata: Metadata = { title: "Coming up" };

export default function UpcomingPage() {
  return <UpcomingClient />;
}
