import type { Metadata } from "next";
import AccountsClient from "./accounts-client";

export const metadata: Metadata = { title: "Bank accounts" };

export default function AccountsPage() {
  return <AccountsClient />;
}
