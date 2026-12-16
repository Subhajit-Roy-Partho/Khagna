import type { Metadata } from "next";
import CheatSheetClient from "./cheatsheet-client";

export const metadata: Metadata = { title: "Cheat sheet" };

export default function CheatSheetPage() {
  return <CheatSheetClient />;
}
