import { cookies } from "next/headers";
import { createHash, createHmac, timingSafeEqual } from "crypto";
import { db } from "@/lib/db";

export const SESSION_COOKIE = "pp_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  role: string;
}

/* ------------------------- stateless sessions ------------------------- */
/**
 * Sessions are carried in a tamper-proof SIGNED COOKIE instead of rows in
 * the database. Why: the serverless (Vercel) deployment runs against a
 * build-time embedded, read-only SQLite snapshot — reads work, writes
 * cannot persist. Login must therefore not depend on a DB write (the old
 * `db.session.create` made sign-in return 503/500 on such deployments).
 *
 * - login/logout = zero DB writes → work identically everywhere
 * - the cookie is HMAC-SHA256 signed; tampering invalidates it
 * - `getAuthUser` still resolves the user from the DB on every request,
 *   so changing/deleting the user invalidates access immediately
 */
let cachedSecret: string | null = null;

async function sessionSecret(): Promise<string> {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (cachedSecret) return cachedSecret;
  try {
    // Derive a stable per-database secret so every serverless instance
    // (they all run the same embedded snapshot) verifies the same
    // signatures. Rotating the admin password revokes all sessions.
    const admin = await db.user.findFirst({ where: { role: "ADMIN" }, orderBy: { createdAt: "asc" } });
    const base = admin ? `pp:${admin.id}:${admin.passwordHash}` : "pp:no-users";
    cachedSecret = createHash("sha256").update(`patentpulse-session:${base}`).digest("hex");
  } catch {
    cachedSecret = createHash("sha256").update("patentpulse-session:fallback").digest("hex");
  }
  return cachedSecret;
}

async function signToken(userId: string, expiresAt: number): Promise<string> {
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp: expiresAt })).toString("base64url");
  const sig = createHmac("sha256", await sessionSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

async function verifyToken(token: string): Promise<string | null> {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  try {
    const expected = Buffer.from(createHmac("sha256", await sessionSecret()).update(payload).digest("base64url"), "utf8");
    const got = Buffer.from(sig, "utf8");
    if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { uid?: string; exp?: number };
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed.uid;
  } catch {
    return null;
  }
}

/** Create a signed session cookie (no DB write). */
export async function createSession(userId: string): Promise<string> {
  const token = await signToken(userId, Date.now() + SESSION_TTL_MS);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
  return token;
}

/** Resolve the signed-in user (or null) from the session cookie. */
export async function getAuthUser(): Promise<AuthUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const uid = await verifyToken(token);
  if (!uid) return null;
  const user = await db.user.findUnique({
    where: { id: uid },
    select: { id: true, email: true, name: true, role: true },
  });
  return user ?? null;
}

/** Require any authenticated user; returns null when not signed in. */
export async function requireUser(): Promise<AuthUser | null> {
  return getAuthUser();
}

/** Require an ADMIN user; returns null otherwise. */
export async function requireAdmin(): Promise<AuthUser | null> {
  const user = await getAuthUser();
  return user && user.role === "ADMIN" ? user : null;
}

/** Clear the session cookie (no DB write — works on read-only deployments). */
export async function destroySession(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}
