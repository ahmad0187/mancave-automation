import { z } from "zod";
import { route, parseBody, ApiError } from "@/lib/api";
import { testConnection } from "@/lib/providers/whatsapp";
import { testResend, sendEmail } from "@/lib/providers/resend";
import { normalizeEmail } from "@/lib/phone";
import { getSettings } from "@/lib/settings";
import { execute } from "@/lib/db";
import { audit } from "@/lib/audit";
import { config } from "@/lib/env";

const schema = z.object({ integration: z.enum(["whatsapp", "email", "email_send"]), to: z.string().trim().max(254).optional() });

export const POST = route("settings:edit", async ({ req, user, meta }) => {
  const body = await parseBody(req, schema);
  if (body.integration === "whatsapp") return testConnection();
  if (body.integration === "email") return testResend();
  const e = normalizeEmail(body.to ?? "");
  if (!e || !e.ok) throw new ApiError(422, "Enter a valid email address for the test.");
  const s = await getSettings();
  const result = await sendEmail({
    to: e.email,
    subject: `Acceltor Outreach test email for ${s.workspace_name}`,
    html: `<p>This is a test email from <strong>Acceltor Outreach</strong> for ${s.workspace_name}.</p><p>If you received it, Resend is configured correctly.</p>`,
    text: `This is a test email from Acceltor Outreach for ${s.workspace_name}. If you received it, Resend is configured correctly.`,
    fromName: s.default_sender_name,
    replyTo: s.default_reply_to,
    idempotencyKey: `settings-test-${user.id}-${Date.now()}`,
  });
  await execute(
    "INSERT INTO messages (channel, direction, provider, provider_message_id, to_address, subject, status, is_test, error_message, sent_at) VALUES ('email', 'outbound', ?, ?, ?, 'Integration test', ?, 1, ?, UTC_TIMESTAMP())",
    [result.ok && result.simulated ? "simulated" : "resend", result.ok ? result.providerMessageId : null, e.email, result.ok ? (result.simulated ? "simulated" : "sent") : "failed", result.ok ? null : result.message.slice(0, 1000)],
  );
  await audit({ userId: user.id, action: "settings.test_email", details: { to: e.email, ok: result.ok }, meta });
  if (!result.ok) return { ok: false, simulated: false, message: `Resend rejected the email: ${result.message}` };
  return { ok: true, simulated: result.simulated, message: result.simulated ? (config.forceMock() ? "Simulated only — PROVIDER_MOCK_MODE=true, so nothing was sent." : "Simulated only — RESEND_API_KEY/EMAIL_FROM are not set, so nothing was sent.") : `Accepted by Resend (id ${result.providerMessageId}). Check the inbox.` };
});
