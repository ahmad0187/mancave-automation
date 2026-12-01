import { z } from "zod";
import { route, parseBody, ApiError } from "@/lib/api";
import { getSettings, saveSettings } from "@/lib/settings";
import { isValidTimeZone } from "@/lib/time";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { audit } from "@/lib/audit";

const schema = z.object({
  workspace_name: z.string().trim().min(1).max(100),
  timezone: z.string().trim().refine(isValidTimeZone, "Unknown time zone."),
  ai_enabled: z.boolean(),
  default_sender_name: z.string().trim().max(100).default(""),
  default_reply_to: z.string().trim().max(254).default(""),
  test_whatsapp_number: z.string().trim().max(40).default(""),
  test_email: z.string().trim().max(254).default(""),
});

export const GET = route("settings:view", async () => getSettings());

export const PUT = route("settings:edit", async ({ req, user, meta }) => {
  const s = await parseBody(req, schema);
  const fields: Record<string, string> = {};
  if (s.default_reply_to) {
    const e = normalizeEmail(s.default_reply_to);
    if (!e || !e.ok) fields.default_reply_to = "Enter a valid email.";
  }
  if (s.test_email) {
    const e = normalizeEmail(s.test_email);
    if (!e || !e.ok) fields.test_email = "Enter a valid email.";
  }
  let wa = "";
  if (s.test_whatsapp_number) {
    const p = normalizePhone(s.test_whatsapp_number, null);
    if (!p || !p.ok) fields.test_whatsapp_number = "Use international format, e.g. +923001234567.";
    else wa = p.e164;
  }
  if (Object.keys(fields).length) throw new ApiError(422, "Please fix the highlighted fields.", fields);
  await saveSettings({ ...s, test_whatsapp_number: wa }, user.id);
  await audit({ userId: user.id, action: "settings.updated", entityType: "settings", details: { keys: Object.keys(s) }, meta });
  return { ok: true };
});
