import { z } from "zod";
import { route, parseBody, ApiError } from "@/lib/api";
import { execute, isDuplicateKeyError, query } from "@/lib/db";
import { hashPassword, passwordSchema } from "@/lib/auth/password";
import { audit } from "@/lib/audit";

const schema = z.object({
  name: z.string().trim().min(1).max(150),
  email: z.string().trim().toLowerCase().email(),
  role: z.enum(["admin", "manager", "viewer"]),
  password: passwordSchema,
});

export const GET = route("users:manage", async () => ({
  users: await query("SELECT id, name, email, role, status, last_login_at, created_at FROM users ORDER BY id"),
}));

export const POST = route("users:manage", async ({ req, user, meta }) => {
  const b = await parseBody(req, schema);
  try {
    const r = await execute("INSERT INTO users (name, email, role, password_hash, password_changed_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())", [b.name, b.email, b.role, await hashPassword(b.password)]);
    await audit({ userId: user.id, action: "user.created", entityType: "user", entityId: r.insertId, details: { email: b.email, role: b.role }, meta });
    return { id: r.insertId };
  } catch (err) {
    if (isDuplicateKeyError(err)) throw new ApiError(409, "A user with this email already exists.");
    throw err;
  }
});
