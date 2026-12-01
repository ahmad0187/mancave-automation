import { route, parseBody } from "@/lib/api";
import { campaignInputSchema, createCampaign } from "@/lib/campaigns";
import { query } from "@/lib/db";
import { audit } from "@/lib/audit";

export const GET = route("campaigns:view", async () => ({
  campaigns: await query("SELECT id, name, channel, status, scheduled_at, launched_at, eligible_count, created_at FROM campaigns ORDER BY id DESC LIMIT 200"),
}));

export const POST = route("campaigns:edit", async ({ req, user, meta }) => {
  const input = await parseBody(req, campaignInputSchema);
  const id = await createCampaign(input, user.id);
  await audit({ userId: user.id, action: "campaign.created", entityType: "campaign", entityId: id, meta });
  return { id };
});
