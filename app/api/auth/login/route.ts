import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { queryOne, execute } from "@/lib/db";
import { verifyPassword, DUMMY_HASH } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { hitRateLimit, clearRateLimit } from "@/lib/auth/rate-limit";
import { metaFromHeaders } from "@/lib/request";
import { audit } from "@/lib/audit";
import { errorResponse, ApiError, CSRF_HEADER } from "@/lib/api";

const schema = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email."), password: z.string().min(1, "Enter your password.").max(200) });

export async function POST(req: NextRequest) {
  try {
    if (req.headers.get(CSRF_HEADER) !== "1") throw new ApiError(403, "Request blocked by CSRF protection.");
    const meta = metaFromHeaders(req.headers);
    const { email, password } = schema.parse(await req.json().catch(() => ({})));

    const ipLimit = await hitRateLimit(`login:ip:${meta.ip}`, 30, 15 * 60);
    const acctLimit = await hitRateLimit(`login:acct:${email}`, 5, 15 * 60);
    if (!ipLimit.allowed || !acctLimit.allowed) {
      const wait = Math.ceil(Math.max(ipLimit.allowed ? 0 : ipLimit.retryAfter, acctLimit.allowed ? 0 : acctLimit.retryAfter) / 60);
      await audit({ action: "auth.login_rate_limited", entityType: "user", details: { email }, meta });
      return NextResponse.json({ error: `Too many sign-in attempts. Try again in about ${wait} minute(s).` }, { status: 429 });
    }

    const user = await queryOne<{ id: number; password_hash: string; status: string }>("SELECT id, password_hash, status FROM users WHERE email = ?", [email]);
    const valid = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !valid || user.status !== "active") {
      await audit({ userId: user?.id ?? null, action: "auth.login_failed", entityType: "user", details: { email }, meta });
      return NextResponse.json({ error: "Email or password is incorrect." }, { status: 401 });
    }
    await clearRateLimit(`login:acct:${email}`);
    await createSession(user.id, meta);
    await execute("UPDATE users SET last_login_at = UTC_TIMESTAMP() WHERE id = ?", [user.id]);
    await audit({ userId: user.id, action: "auth.login", entityType: "user", entityId: user.id, meta });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
