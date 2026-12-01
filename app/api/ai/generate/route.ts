import { route, parseBody, ApiError } from "@/lib/api";
import { aiRequestSchema, generateCopy } from "@/lib/ai";
import { getSettings } from "@/lib/settings";
import { hitRateLimit } from "@/lib/auth/rate-limit";
import { audit } from "@/lib/audit";

/** Returns draft copy for the editor. It is never sent automatically. */
export const POST = route("ai:use", async ({ req, user, meta }) => {
  const settings = await getSettings();
  if (!settings.ai_enabled) throw new ApiError(403, "AI assistance is turned off in Settings.");
  const body = await parseBody(req, aiRequestSchema);
  const limit = await hitRateLimit(`ai:${user.id}`, 40, 3600);
  if (!limit.allowed) throw new ApiError(429, "AI request limit reached (40 per hour). Try again later.");
  const variations = await generateCopy(body);
  await audit({ userId: user.id, action: "ai.generated", details: { action: body.action, channel: body.channel }, meta });
  return { variations };
});
