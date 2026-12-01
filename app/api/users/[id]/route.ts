import { z } from "zod";
import { route, parseBody, intParam, ApiError } from "@/lib/api";
import { execute, queryOne } from "@/lib/db";
import { audit } from "@/lib/audit";

const schema = z.object({ role: z.enum(["admin", "manager", "viewer"]).optional(), status: z.enum(["active", "disabled"]).optional() });

export const PUT = route<{ id: string }>("users:manage", async ({ req, params, user, meta }) => {
  const id = intParam(params.id);
  if (id === user.id) throw new ApiError(400, "You cannot change your own role or status.");
  const target = await queryOne<{ role: string }>("SELECT role FROM users WHERE id = ?", [id]);
  if (!target) throw new ApiError(404, "User not found.");
  if (target.role === "owner") throw new ApiError(403, "The owner account cannot be changed here.");
  const b = await parseBody(req, schema);
  if (b.role) await execute("UPDATE users SET role = ? WHERE id = ?", [b.role, id]);
  if (b.status) {
    await execute("UPDATE users SET status = ? WHERE id = ?", [b.status, id]);
    if (b.status === "disabled") await execute("DELETE FROM sessions WHERE user_id = ?", [id]);
  }
  await audit({ userId: user.id, action: "user.updated", entityType: "user", entityId: id, details: b, meta });
  return { ok: true };
});
