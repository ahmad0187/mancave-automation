import { route, parseBody, intParam, ApiError } from "@/lib/api";
import { campaignInputSchema, deleteDraft, getCampaign, updateCampaign } from "@/lib/campaigns";
import { audit } from "@/lib/audit";

type P = { id: string };

export const GET = route<P>("campaigns:view", async ({ params }) => {
  const c = await getCampaign(intParam(params.id));
  if (!c) throw new ApiError(404, "Campaign not found.");
  return c;
});

export const PUT = route<P>("campaigns:edit", async ({ req, params, user, meta }) => {
  const id = intParam(params.id);
  await updateCampaign(id, await parseBody(req, campaignInputSchema));
  await audit({ userId: user.id, action: "campaign.updated", entityType: "campaign", entityId: id, meta });
  return { ok: true };
});

export const DELETE = route<P>("campaigns:edit", async ({ params, user, meta }) => {
  const id = intParam(params.id);
  await deleteDraft(id);
  await audit({ userId: user.id, action: "campaign.deleted", entityType: "campaign", entityId: id, meta });
  return { ok: true };
});
