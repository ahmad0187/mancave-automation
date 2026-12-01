import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { pool, queryOne, execute } from "@/lib/db";
import { env } from "@/lib/env";
import { hashPassword, passwordSchema } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { hitRateLimit } from "@/lib/auth/rate-limit";
import { metaFromHeaders } from "@/lib/request";
import { audit } from "@/lib/audit";
import { errorResponse, ApiError, CSRF_HEADER } from "@/lib/api";
import { runMigrations } from "@/scripts/lib/migrator.mjs";

const schema = z
  .object({
    token: z.string().min(1, "Enter the setup token."),
    name: z.string().trim().min(1, "Enter your name.").max(150),
    email: z.string().trim().toLowerCase().email("Enter a valid email."),
    password: passwordSchema,
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords do not match." });

function tokenMatches(given: string): boolean {
  const expected = env().SETUP_TOKEN;
  if (!expected) return false;
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/** One-time creation of the first owner account. Disabled once any user exists. */
export async function POST(req: NextRequest) {
  try {
    if (req.headers.get(CSRF_HEADER) !== "1") throw new ApiError(403, "Request blocked by CSRF protection.");
    const meta = metaFromHeaders(req.headers);
    if (!env().SETUP_TOKEN) throw new ApiError(503, "Set SETUP_TOKEN in the environment variables to enable first-time setup.");
    const conn = await pool().getConnection();
    try {
      await runMigrations(conn);
    } finally {
      conn.release();
    }
    const limit = await hitRateLimit(`setup:${meta.ip}`, 10, 15 * 60);
    if (!limit.allowed) throw new ApiError(429, "Too many attempts. Try again later.");
    const body = schema.parse(await req.json().catch(() => ({})));
    if (!tokenMatches(body.token)) throw new ApiError(403, "The setup token is incorrect.");
    const existing = await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM users");
    if (Number(existing?.n) > 0) throw new ApiError(409, "Setup is already complete. Sign in instead.");
    const res = await execute("INSERT INTO users (email, name, password_hash, role, password_changed_at) VALUES (?, ?, ?, 'owner', UTC_TIMESTAMP())", [
      body.email,
      body.name,
      await hashPassword(body.password),
    ]);
    await audit({ userId: res.insertId, action: "setup.owner_created", entityType: "user", entityId: res.insertId, meta });
    await createSession(res.insertId, meta);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
