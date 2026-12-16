import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getDb, initDb } from "@/lib/db";

export type AuthedUser = { name: string; image: string; email: string };
export type AdminUser = AuthedUser & { role: "admin" };

function deny(status: number, error: string): { error: Response } {
  return { error: Response.json({ ok: false, error }, { status }) };
}

/** Signed-in user; `email` is always lower-cased and is the key for all per-user data. */
export async function requireUser(): Promise<{ user: AuthedUser } | { error: Response }> {
  const session = await getServerSession(authOptions);
  const u = session?.user as { name?: string; image?: string; email?: string } | undefined;
  if (!u?.email) return deny(401, "Sign in to make changes.");
  return { user: { name: u.name || u.email, image: u.image || "", email: u.email.toLowerCase() } };
}

/**
 * Admin only. The role is checked against the DATABASE on every call (not the
 * cached JWT) so demoting an admin takes effect immediately.
 */
export async function requireAdmin(): Promise<{ user: AdminUser } | { error: Response }> {
  const auth = await requireUser();
  if ("error" in auth) return auth;
  await initDb();
  const row = (
    await getDb().execute({ sql: "SELECT role FROM users WHERE email=? LIMIT 1", args: [auth.user.email] })
  ).rows[0] as unknown as { role?: string } | undefined;
  if (row?.role !== "admin") return deny(403, "Admin access required.");
  return { user: { ...auth.user, role: "admin" } };
}

/** Role check by e-mail against the database (used where an endpoint serves both users and admins). */
export async function isAdminEmail(email: string): Promise<boolean> {
  await initDb();
  const row = (await getDb().execute({ sql: "SELECT role FROM users WHERE email=? LIMIT 1", args: [email.toLowerCase()] })).rows[0] as unknown as { role?: string } | undefined;
  return row?.role === "admin";
}

export async function audit(actor: string, action: string, target = "", detail = ""): Promise<void> {
  try {
    await getDb().execute({
      sql: "INSERT INTO audit_log (actor_email, action, target, detail) VALUES (?,?,?,?)",
      args: [actor, action, target.slice(0, 200), detail.slice(0, 1000)],
    });
  } catch {
    /* auditing must never break the action */
  }
}
