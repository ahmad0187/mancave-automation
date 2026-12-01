import { z } from "zod";
import { route, parseBody, intParam, ApiError } from "@/lib/api";
import { getCampaign, sendTest } from "@/lib/campaigns";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { hitRateLimit } from "@/lib/auth/rate-limit";
import { audit } from "@/lib/audit";

const schema = z.object({ to: z.string().trim().min(3).max(254) });

/** Sends a single test to the administrator's own number/address. */
export const POST = route<{ id: string }>("campaigns:edit", async ({ req, params, user, meta }) => {
  const c = await getCampaign(intParam(params.id));
  if (!c) throw new ApiError(404, "Campaign not found.");
  const { to } = await parseBody(req, schema);
  const limit = await hitRateLimit(`test-send:${user.id}`, 20, 3600);
  if (!limit.allowed) throw new ApiError(429, "Test message limit reached (20 per hour).");
  let dest: string;
  if (c.channel === "email") {
    const e = normalizeEmail(to);
    if (!e || !e.ok) throw new ApiError(422, "Enter a valid email address.", { to: "Enter a valid email address." });
    dest = e.email;
  } else {
    const p = normalizePhone(to, null);
    if (!p || !p.ok) throw new ApiError(422, "Enter the number in international format, e.g. +923001234567.", { to: "Use international format." });
    dest = p.e164;
  }
  const result = await sendTest(c, dest, user.id);
  await audit({ userId: user.id, action: "campaign.test_sent", entityType: "campaign", entityId: c.id, details: { to: dest, ok: result.ok }, meta });
  if (!result.ok) throw new ApiError(502, `The provider rejected the test: ${result.message}`);
  return {
    ok: true,
    simulated: result.simulated,
    message: result.simulated ? "Simulated only — provider credentials are not configured, so nothing was sent." : "Test accepted by the provider. Delivery is confirmed separately via webhooks.",
  };
});
