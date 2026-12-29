import type { Metadata } from "next";
import FileImport from "@/components/import/FileImport";

export const metadata: Metadata = { title: "Import files" };

export default function ImportPage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <header>
        <h1 className="page-title">Import your bank and card files</h1>
        <p className="page-sub">Drop the files you downloaded. Khagna recognises them, matches your cards and accounts, and you check before anything is saved. No AI is needed for this.</p>
      </header>
      <FileImport />
    </div>
  );
}
