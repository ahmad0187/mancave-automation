import { z } from "zod";
import { route, parseBody, ApiError } from "@/lib/api";
import { queryOne, execute } from "@/lib/db";
import { hashPassword, verifyPassword, passwordSchema } from "@/lib/auth/password";
import { destroyOtherSessions } from "@/lib/auth/session";
import { hitRateLimit } from "@/lib/auth/rate-limit";
import { audit } from "@/lib/audit";

const schema = z
  .object({ current: z.string().min(1, "Enter your current password."), next: passwordSchema, confirm: z.string() })
  .refine((v) => v.next === v.confirm, { path: ["confirm"], message: "Passwords do not match." });

export const POST = route(null, async ({ req, user, meta }) => {
  const body = await parseBody(req, schema);
  const limit = await hitRateLimit(`pwchange:${user.id}`, 5, 15 * 60);
  if (!limit.allowed) throw new ApiError(429, "Too many attempts. Try again later.");
  const row = await queryOne<{ password_hash: string }>("SELECT password_hash FROM users WHERE id = ?", [user.id]);
  if (!row || !(await verifyPassword(body.current, row.password_hash))) throw new ApiError(422, "Current password is incorrect.", { current: "Current password is incorrect." });
  await execute("UPDATE users SET password_hash = ?, password_changed_at = UTC_TIMESTAMP() WHERE id = ?", [await hashPassword(body.next), user.id]);
  await destroyOtherSessions(user.id, user.sessionId);
  await audit({ userId: user.id, action: "auth.password_changed", entityType: "user", entityId: user.id, meta });
  return { ok: true };
});
