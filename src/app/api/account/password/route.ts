import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { getDb, initDb } from "@/lib/db";
import { audit, requireUser } from "@/lib/require-user";

// POST /api/account/password {current, next}: change the password of the signed-in
// password account. Needs the current password (a stolen session alone is not enough).
export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  try {
    const b = (await req.json().catch(() => ({}))) as { current?: unknown; next?: unknown };
    const current = typeof b.current === "string" ? b.current : "";
    const next = typeof b.next === "string" ? b.next : "";
    if (!current) return NextResponse.json({ ok: false, error: "Enter your current password." }, { status: 400 });
    if (next.length < 8) return NextResponse.json({ ok: false, error: "New password must be 8+ characters." }, { status: 400 });
    if (next.length > 200) return NextResponse.json({ ok: false, error: "New password is too long." }, { status: 400 });
    if (next === current) return NextResponse.json({ ok: false, error: "Choose a password different from the current one." }, { status: 400 });
    await initDb();
    const db = getDb();
    const row = (await db.execute({ sql: "SELECT password_hash FROM users WHERE email=? LIMIT 1", args: [auth.user.email] })).rows[0] as
      | { password_hash?: string }
      | undefined;
    const hash = String(row?.password_hash ?? "");
    if (!hash) return NextResponse.json({ ok: false, error: "This account signs in without a password, so there is none to change." }, { status: 400 });
    if (!(await bcrypt.compare(current, hash))) return NextResponse.json({ ok: false, error: "Current password is incorrect." }, { status: 403 });
    await db.execute({ sql: "UPDATE users SET password_hash=? WHERE email=?", args: [await bcrypt.hash(next, 10), auth.user.email] });
    await audit(auth.user.email, "account.password_change");
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, error: "Could not change the password." }, { status: 500 });
  }
}
