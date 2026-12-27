import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { ShieldAlert } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { getDb, initDb } from "@/lib/db";
import AdminClient from "./admin-client";

export const metadata: Metadata = { title: "Admin" };
export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const session = await getServerSession(authOptions);
  const email = String(session?.user?.email || "").toLowerCase();
  if (!email) redirect("/signin?callbackUrl=/admin");

  // Role is read from the DB (not the cached JWT) so a demotion applies at once.
  let isAdmin = false;
  try {
    await initDb();
    const row = (await getDb().execute({ sql: "SELECT role FROM users WHERE email=? LIMIT 1", args: [email] })).rows[0] as unknown as { role?: string } | undefined;
    isAdmin = row?.role === "admin";
  } catch {
    isAdmin = false;
  }

  if (!isAdmin) {
    return (
      <div className="surface surface-pad mx-auto flex max-w-md flex-col items-center text-center" role="alert">
        <span className="icon-tile" aria-hidden>
          <ShieldAlert size={18} />
        </span>
        <h1 className="section-title mt-3">403: Admin access required</h1>
        <p className="page-sub">
          You are signed in as {email}, which does not have the admin role. Ask an existing admin to grant it.
        </p>
        <Link href="/" className="btn btn-secondary btn-sm mt-4">
          Back to home
        </Link>
      </div>
    );
  }

  return <AdminClient me={email} />;
}
