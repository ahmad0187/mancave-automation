import { route, ApiError } from "@/lib/api";
import { syncWhatsAppTemplates } from "@/lib/templates";
import { integrationStatus } from "@/lib/env";
import { audit } from "@/lib/audit";

export const POST = route("templates:edit", async ({ user, meta }) => {
  const s = integrationStatus().whatsapp;
  if (!s.configured) throw new ApiError(503, `Connect WhatsApp first: set ${s.missing.join(", ")}.`);
  try {
    const r = await syncWhatsAppTemplates(user.id);
    await audit({ userId: user.id, action: "template.meta_sync", entityType: "template", details: r, meta });
    return r;
  } catch (err) {
    throw new ApiError(502, (err as Error).message);
  }
});
