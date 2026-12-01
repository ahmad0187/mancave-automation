import "server-only";
import crypto from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { execute, queryOne } from "../db";
import { config, requireEnv } from "../env";
import { can, type Permission, type Role } from "./rbac";
import type { RequestMeta } from "../request";

const SESSION_DAYS = 7;

export type SessionUser = {
  id: number;
  email: string;
  name: string;
  role: Role;
  phone: string | null;
  sessionId: string;
};

export function sessionCookieName(): string {
  return config.appUrl().startsWith("https://") ? "__Host-ao_session" : "ao_session";
}

function sessionIdFromToken(token: string): string {
  const { SESSION_SECRET } = requireEnv(["SESSION_SECRET"], "Session security");
  return crypto.createHmac("sha256", SESSION_SECRET).update(token).digest("hex");
}

export async function createSession(userId: number, meta: RequestMeta): Promise<void> {
  const token = crypto.randomBytes(32).toString("base64url");
  const id = sessionIdFromToken(token);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await execute("INSERT INTO sessions (id, user_id, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?)", [
    id,
    userId,
    expires,
    meta.ip,
    meta.userAgent,
  ]);
  const jar = await cookies();
  jar.set(sessionCookieName(), token, {
    httpOnly: true,
    secure: config.appUrl().startsWith("https://"),
    sameSite: "lax",
    path: "/",
    expires,
  });
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(sessionCookieName())?.value;
  if (token) {
    await execute("DELETE FROM sessions WHERE id = ?", [sessionIdFromToken(token)]).catch(() => {});
  }
  jar.delete(sessionCookieName());
}

export async function destroyOtherSessions(userId: number, keepSessionId: string): Promise<void> {
  await execute("DELETE FROM sessions WHERE user_id = ? AND id <> ?", [userId, keepSessionId]);
}

/** Resolves the signed-in user for this request (memoized per request). */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  const token = jar.get(sessionCookieName())?.value;
  if (!token || token.length > 100) return null;
  const id = sessionIdFromToken(token);
  const row = await queryOne<{
    id: number;
    email: string;
    name: string;
    role: Role;
    phone: string | null;
    status: string;
    stale: number;
  }>(
    `SELECT u.id, u.email, u.name, u.role, u.phone, u.status,
            (s.last_seen_at < UTC_TIMESTAMP() - INTERVAL 10 MINUTE) AS stale
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.expires_at > UTC_TIMESTAMP()`,
    [id],
  );
  if (!row || row.status !== "active") return null;
  if (Number(row.stale) === 1) {
    // Sliding expiration, written at most every 10 minutes.
    await execute(
      "UPDATE sessions SET last_seen_at = UTC_TIMESTAMP(), expires_at = GREATEST(expires_at, UTC_TIMESTAMP() + INTERVAL ? DAY) WHERE id = ?",
      [SESSION_DAYS, id],
    ).catch(() => {});
  }
  return { id: Number(row.id), email: row.email, name: row.name, role: row.role, phone: row.phone, sessionId: id };
});

/** For server components/pages: redirects to /login when signed out. */
export async function requireUser(permission?: Permission): Promise<SessionUser> {
  const user = await getSession();
  if (!user) redirect("/login");
  if (permission && !can(user.role, permission)) redirect("/dashboard?denied=1");
  return user;
}

export async function pruneSessions(): Promise<void> {
  await execute("DELETE FROM sessions WHERE expires_at < UTC_TIMESTAMP()");
}
