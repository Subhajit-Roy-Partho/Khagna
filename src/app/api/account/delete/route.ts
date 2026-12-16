import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { getDb, initDb } from "@/lib/db";
import { purgeStatements } from "@/lib/account-purge";
import { audit, requireUser } from "@/lib/require-user";

const CONFIRM = "DELETE MY ACCOUNT";

// POST /api/account/delete { password?, confirm: "DELETE MY ACCOUNT" }
// Permanently deletes the signed-in account and everything stored about it. Session only
// (an agent token can never reach this route). Password accounts must re-enter the password.
// The last remaining admin cannot delete themselves (promote someone else first).
export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  try {
    const b = (await req.json().catch(() => ({}))) as { password?: unknown; confirm?: unknown };
    if (b.confirm !== CONFIRM) return NextResponse.json({ ok: false, error: `Type ${CONFIRM} to confirm.` }, { status: 400 });
    await initDb();
    const db = getDb();
    const email = auth.user.email;
    const row = (await db.execute({ sql: "SELECT id, password_hash, role FROM users WHERE lower(email)=? LIMIT 1", args: [email] })).rows[0] as
      | { id?: number; password_hash?: string; role?: string }
      | undefined;
    if (!row) return NextResponse.json({ ok: false, error: "Account not found." }, { status: 404 });
    const hash = String(row.password_hash ?? "");
    if (hash) {
      const pw = typeof b.password === "string" ? b.password : "";
      if (!pw) return NextResponse.json({ ok: false, error: "Enter your password to confirm." }, { status: 400 });
      if (!(await bcrypt.compare(pw, hash))) return NextResponse.json({ ok: false, error: "Password is incorrect." }, { status: 403 });
    }
    const res = await db.batch(
      [
        {
          sql: "DELETE FROM users WHERE lower(email)=? AND (COALESCE(role,'user')<>'admin' OR (SELECT COUNT(*) FROM users WHERE role='admin') > 1)",
          args: [email],
        },
        ...purgeStatements(email, Number(row.id) || null),
      ],
      "write"
    );
    if (res[0].rowsAffected === 0) {
      return NextResponse.json({ ok: false, error: "You are the only admin. Make another user an admin before deleting this account." }, { status: 409 });
    }
    await audit("deleted-user", "account.delete", "", "self-service account deletion");
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not delete the account." }, { status: 500 });
  }
}
