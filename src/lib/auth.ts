import type { NextAuthOptions } from "next-auth";
import GithubProvider from "next-auth/providers/github";
import GoogleProvider from "next-auth/providers/google";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { getDb, initDb } from "./db";

export const authOptions: NextAuthOptions = {
  // OAuth apps (any subset works — configure what you have, see docs/06):
  //  GitHub:  github.com/settings/developers → AUTH_GITHUB_ID / AUTH_GITHUB_SECRET
  //  Google:  console.cloud.google.com → AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET
  // Username+password accounts live in the users table (bcrypt-hashed).
  providers: [
    // Only register OAuth providers that are actually configured. Registering
    // Github/Google with empty clientId/Secret makes every signIn("github")
    // redirect to /api/auth/error?error=Configuration, which is what users saw.
    ...((process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET)
      ? [
          GithubProvider({
            clientId: process.env.AUTH_GITHUB_ID,
            clientSecret: process.env.AUTH_GITHUB_SECRET,
          }),
        ]
      : []),
    ...((process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET)
      ? [
          GoogleProvider({
            clientId: process.env.AUTH_GOOGLE_ID,
            clientSecret: process.env.AUTH_GOOGLE_SECRET,
          }),
        ]
      : []),
    CredentialsProvider({
      name: "Email + password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(creds) {
        const email = String(creds?.email || "").toLowerCase().trim();
        const password = String(creds?.password || "");
        if (!email || !password) return null;
        await initDb();
        const row = (
          await getDb().execute({ sql: "SELECT * FROM users WHERE email=? LIMIT 1", args: [email] })
        ).rows[0] as unknown as
          | { id: number; name: string; email: string; password_hash: string; image: string }
          | undefined;
        if (!row?.password_hash) return null;
        const ok = await bcrypt.compare(password, row.password_hash);
        if (!ok) return null;
        return { id: String(row.id), name: row.name || email, email: row.email, image: row.image || "" };
      },
    }),
  ],
  session: { strategy: "jwt" },
  // NEXTAUTH_SECRET must be set on Vercel (production) — without it JWT
  // signing fails and even email sign-up lands on /api/auth/error.
  secret: process.env.NEXTAUTH_SECRET,
  pages: { signIn: "/signin", error: "/signin" },
  callbacks: {
    // OAuth sign-ins never went through /api/auth/register, so make sure every
    // user has a row in `users` (the admin panel and wallet are keyed by email).
    async signIn({ user }) {
      try {
        const email = String(user?.email || "").toLowerCase().trim();
        if (email) {
          await initDb();
          await getDb().execute({
            sql: "INSERT INTO users (name, email, password_hash, image) VALUES (?,?,?,?) ON CONFLICT(email) DO UPDATE SET image=CASE WHEN users.image='' THEN excluded.image ELSE users.image END",
            args: [user?.name || email, email, "", user?.image || ""],
          });
        }
      } catch {
        /* never block a sign-in because bookkeeping failed */
      }
      return true;
    },
    // Role lives in the DB so it can be changed without a new deploy. It is
    // cached in the JWT and re-read at most every 5 minutes (or on update()).
    async jwt({ token, trigger }) {
      const email = String(token.email || "").toLowerCase();
      const stale = !token.roleCheckedAt || Date.now() - token.roleCheckedAt > 5 * 60_000;
      if (email && (stale || trigger === "update")) {
        try {
          await initDb();
          const r = (await getDb().execute({ sql: "SELECT role FROM users WHERE email=? LIMIT 1", args: [email] })).rows[0] as unknown as { role?: string } | undefined;
          token.role = r?.role === "admin" ? "admin" : "user";
          token.roleCheckedAt = Date.now();
        } catch {
          token.role = token.role ?? "user";
        }
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        if (token.sub) session.user.id = token.sub;
        session.user.role = token.role === "admin" ? "admin" : "user";
      }
      return session;
    },
  },
};

export function authConfigured(): boolean {
  return Boolean(
    (process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET) ||
      (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET)
  );
}
