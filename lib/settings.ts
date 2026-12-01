import "server-only";
import { cache } from "react";
import { query, execute } from "./db";
import { config, env } from "./env";

export type AppSettings = {
  workspace_name: string;
  timezone: string;
  ai_enabled: boolean;
  default_sender_name: string;
  default_reply_to: string;
  test_whatsapp_number: string;
  test_email: string;
};

export const getSettings = cache(async (): Promise<AppSettings> => {
  const rows = await query<{ setting_key: string; setting_value: string | null }>(
    "SELECT setting_key, setting_value FROM application_settings",
  ).catch(() => []);
  const map = new Map(rows.map((r) => [r.setting_key, r.setting_value ?? ""]));
  const e = env();
  return {
    workspace_name: map.get("workspace_name") || config.workspaceName(),
    timezone: map.get("timezone") || config.timezone(),
    ai_enabled: (map.get("ai_enabled") ?? "true") === "true",
    default_sender_name: map.get("default_sender_name") || e.EMAIL_FROM_NAME || config.workspaceName(),
    default_reply_to: map.get("default_reply_to") || e.EMAIL_REPLY_TO || "",
    test_whatsapp_number: map.get("test_whatsapp_number") || "",
    test_email: map.get("test_email") || "",
  };
});

export async function saveSettings(values: Partial<Record<keyof AppSettings, string | boolean>>, userId: number) {
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) continue;
    await execute(
      `INSERT INTO application_settings (setting_key, setting_value, updated_by) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      [key, String(value), userId],
    );
  }
}
