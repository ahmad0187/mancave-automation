import { z } from "zod";
import { route, parseBody, intParam, ApiError } from "@/lib/api";
import { launchCampaign } from "@/lib/campaigns";
import { zonedLocalToUtc } from "@/lib/time";
import { getSettings } from "@/lib/settings";
import { audit } from "@/lib/audit";

const schema = z.object({
  mode: z.enum(["now", "schedule"]),
  scheduledLocal: z.string().optional(),
  confirm: z.literal(true, { message: "Confirm that you want to send this campaign." }),
});

export const POST = route<{ id: string }>("campaigns:launch", async ({ req, params, user, meta }) => {
  const id = intParam(params.id);
  const body = await parseBody(req, schema);
  let when: { mode: "now" } | { mode: "schedule"; at: Date } = { mode: "now" };
  if (body.mode === "schedule") {
    if (!body.scheduledLocal) throw new ApiError(422, "Choose a date and time.");
    const { timezone } = await getSettings();
    when = { mode: "schedule", at: zonedLocalToUtc(body.scheduledLocal, timezone) };
  }
  const result = await launchCampaign(id, when, user.id);
  await audit({ userId: user.id, action: "campaign.launched", entityType: "campaign", entityId: id, details: { ...result, mode: body.mode }, meta });
  return result;
});
