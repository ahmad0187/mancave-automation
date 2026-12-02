import { route, intParam } from "@/lib/api";
import { submitTemplateToMeta } from "@/lib/templates";
import { audit } from "@/lib/audit";

type P = { id: string };

/** Submits a WhatsApp template to Meta for review, straight from the app. */
export const POST = route<P>("templates:edit", async ({ params, user, meta }) => {
  const id = intParam(params.id);
  const r = await submitTemplateToMeta(id);
  await audit({ userId: user.id, action: "template.meta_submitted", entityType: "template", entityId: id, details: { status: r.status }, meta });
  return r;
});
