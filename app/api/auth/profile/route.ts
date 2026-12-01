import { z } from "zod";
import { route, parseBody, ApiError } from "@/lib/api";
import { execute } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";
import { audit } from "@/lib/audit";

const schema = z.object({ name: z.string().trim().min(1, "Enter your name.").max(150), phone: z.string().trim().max(40).default("") });

export const PUT = route(null, async ({ req, user, meta }) => {
  const body = await parseBody(req, schema);
  let phone: string | null = null;
  if (body.phone) {
    const p = normalizePhone(body.phone, null);
    if (!p || !p.ok) throw new ApiError(422, "Enter the number in international format, e.g. +923001234567.", { phone: "Use international format, e.g. +923001234567." });
    phone = p.e164;
  }
  await execute("UPDATE users SET name = ?, phone = ? WHERE id = ?", [body.name, phone, user.id]);
  await audit({ userId: user.id, action: "user.profile_updated", entityType: "user", entityId: user.id, meta });
  return { ok: true };
});
