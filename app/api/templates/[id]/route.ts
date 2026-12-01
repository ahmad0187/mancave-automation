import { route, parseBody, intParam, ApiError } from "@/lib/api";
import { execute, queryOne } from "@/lib/db";
import { getTemplate, templateInputSchema, updateTemplate } from "@/lib/templates";
import { audit } from "@/lib/audit";

type P = { id: string };

export const GET = route<P>("campaigns:view", async ({ params }) => {
  const t = await getTemplate(intParam(params.id));
  if (!t) throw new ApiError(404, "Template not found.");
  return t;
});

export const PUT = route<P>("templates:edit", async ({ req, params, user, meta }) => {
  const id = intParam(params.id);
  await updateTemplate(id, await parseBody(req, templateInputSchema));
  await audit({ userId: user.id, action: "template.updated", entityType: "template", entityId: id, meta });
  return { ok: true };
});

export const DELETE = route<P>("templates:edit", async ({ params, user, meta }) => {
  const id = intParam(params.id);
  const used = await queryOne("SELECT id FROM campaigns WHERE template_id = ? LIMIT 1", [id]);
  if (used) {
    await execute("UPDATE message_templates SET status = 'archived' WHERE id = ?", [id]);
    await audit({ userId: user.id, action: "template.archived", entityType: "template", entityId: id, meta });
    return { ok: true, archived: true };
  }
  await execute("DELETE FROM message_templates WHERE id = ?", [id]);
  await audit({ userId: user.id, action: "template.deleted", entityType: "template", entityId: id, meta });
  return { ok: true, archived: false };
});
