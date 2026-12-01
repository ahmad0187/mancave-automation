import { route, parseBody } from "@/lib/api";
import { createTemplate, listTemplates, templateInputSchema } from "@/lib/templates";
import { audit } from "@/lib/audit";

export const GET = route("campaigns:view", async ({ req }) => ({ templates: await listTemplates(req.nextUrl.searchParams.get("channel") ?? undefined) }));

export const POST = route("templates:edit", async ({ req, user, meta }) => {
  const t = await parseBody(req, templateInputSchema);
  const id = await createTemplate(t, user.id);
  await audit({ userId: user.id, action: "template.created", entityType: "template", entityId: id, meta });
  return { id };
});
