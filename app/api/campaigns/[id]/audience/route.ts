import { route, intParam, ApiError } from "@/lib/api";
import { audienceSummary, getCampaign, launchCheck } from "@/lib/campaigns";

/** Selected / eligible / excluded counts with reasons, plus launch blockers. */
export const GET = route<{ id: string }>("campaigns:view", async ({ params }) => {
  const c = await getCampaign(intParam(params.id));
  if (!c) throw new ApiError(404, "Campaign not found.");
  const [summary, check] = await Promise.all([audienceSummary(c), launchCheck(c)]);
  return { ...summary, check };
});
