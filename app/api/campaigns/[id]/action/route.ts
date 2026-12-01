import { z } from "zod";
import { route, parseBody, intParam } from "@/lib/api";
import { cancelCampaign, duplicateCampaign, pauseCampaign, resumeCampaign } from "@/lib/campaigns";
import { can } from "@/lib/auth/rbac";
import { ApiError } from "@/lib/api";
import { audit } from "@/lib/audit";

const schema = z.object({ action: z.enum(["pause", "resume", "cancel", "duplicate"]) });

export const POST = route<{ id: string }>("campaigns:edit", async ({ req, params, user, meta }) => {
  const id = intParam(params.id);
  const { action } = await parseBody(req, schema);
  if (action === "resume" && !can(user.role, "campaigns:launch")) throw new ApiError(403, "Only administrators can resume sending.");
  let result: Record<string, unknown> = { ok: true };
  if (action === "pause") await pauseCampaign(id);
  else if (action === "resume") await resumeCampaign(id);
  else if (action === "cancel") await cancelCampaign(id);
  else result = { ok: true, id: await duplicateCampaign(id, user.id) };
  await audit({ userId: user.id, action: `campaign.${action}`, entityType: "campaign", entityId: id, meta });
  return result;
});
