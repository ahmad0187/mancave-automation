import { z } from "zod";
import { route, parseBody, intParam, ApiError } from "@/lib/api";
import { queryOne, transaction } from "@/lib/db";
import { clearOptOut, optOut } from "@/lib/consent";
import { audit } from "@/lib/audit";

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("record_consent"),
    channel: z.enum(["whatsapp", "email"]),
    source: z.string().trim().min(3, "Describe where the new consent came from.").max(255),
    evidence: z.string().trim().min(3, "Add evidence, e.g. form reference or message date.").max(1000),
  }),
  z.object({ action: z.literal("opt_out"), channel: z.enum(["whatsapp", "email"]), source: z.string().trim().max(255).default("Recorded by administrator") }),
]);

export const POST = route<{ id: string }>("customers:edit", async ({ req, params, user, meta }) => {
  const id = intParam(params.id);
  const body = await parseBody(req, schema);
  const c = await queryOne<{ whatsapp_number: string | null; email_normalized: string | null }>("SELECT whatsapp_number, email_normalized FROM customers WHERE id = ?", [id]);
  if (!c) throw new ApiError(404, "Customer not found.");
  await transaction(async (conn) => {
    if (body.action === "record_consent") await clearOptOut(id, body.channel, body.source, body.evidence, user.id, conn);
    else {
      const value = body.channel === "whatsapp" ? c.whatsapp_number : c.email_normalized;
      await optOut(id, body.channel, value ?? "", body.channel === "email" ? "unsubscribed" : "opt_out", body.source, { userId: user.id }, conn);
    }
  });
  await audit({ userId: user.id, action: `customer.${body.action}`, entityType: "customer", entityId: id, details: { channel: body.channel }, meta });
  return { ok: true };
});
