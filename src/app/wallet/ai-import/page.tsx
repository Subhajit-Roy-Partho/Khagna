import type { Metadata } from "next";
import AiImport from "@/components/ai/AiImport";

export const metadata: Metadata = { title: "Read a statement or screenshot" };

export default function AiImportPage() {
  return (
    <div className="grid gap-4">
      <header>
        <h1 className="page-title">Read a statement or screenshot</h1>
        <p className="page-sub">An AI model you choose reads a photo, screenshot or PDF of a statement, card screen or offer list. You review everything before it is saved.</p>
      </header>
      <AiImport />
    </div>
  );
}
