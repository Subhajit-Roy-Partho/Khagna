import { getDb, initDb } from "@/lib/db";
import Link from "next/link";
import { ArrowLeft, CreditCard } from "lucide-react";
import CardDetailClient from "./client";

export const dynamic = "force-dynamic";

async function getCard(id: number) {
  await initDb();
  const db = getDb();
  const card = (
    await db.execute({ sql: "SELECT * FROM cards WHERE id=? LIMIT 1", args: [id] })
  ).rows[0] as unknown as Record<string, unknown> | undefined;
  if (!card) return null;
  const benefits = (
    await db.execute({ sql: "SELECT * FROM card_benefits WHERE card_id=? ORDER BY reward_rate DESC", args: [id] })
  ).rows as unknown as Record<string, unknown>[];
  return { card, benefits };
}

export default async function CardDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await getCard(Number(id));
  if (!data) {
    return (
      <div className="surface surface-pad mx-auto flex max-w-md flex-col items-center text-center">
        <span className="grid h-12 w-12 place-items-center rounded-lg border border-line bg-canvas text-ink-mute" aria-hidden="true">
          <CreditCard size={22} />
        </span>
        <p className="section-title mt-3">Card not found.</p>
        <p className="page-sub">This card may have been removed or the link may be incorrect.</p>
        <Link href="/cards" className="btn btn-secondary btn-sm mt-4">
          <ArrowLeft size={14} aria-hidden />
          Back to cards
        </Link>
      </div>
    );
  }
  return <CardDetailClient card={data.card} benefits={data.benefits} />;
}
