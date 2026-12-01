import "server-only";
import { listSegments } from "./segments";
import { listTemplates } from "./templates";
import { getSettings } from "./settings";
import { integrationStatus } from "./env";

export async function campaignEditorData() {
  const [segments, templates, settings] = await Promise.all([listSegments(), listTemplates(), getSettings()]);
  return {
    segments: segments.map((s) => ({ id: Number(s.id), name: s.name })),
    templates: templates.map((t) => ({
      id: Number(t.id),
      name: t.name,
      channel: t.channel,
      status: t.status,
      subject: t.subject,
      body: t.body,
      html_body: t.html_body,
      meta_status: t.meta_status,
      meta_template_name: t.meta_template_name,
      meta_param_mapping: t.meta_param_mapping,
    })),
    ai: { enabled: settings.ai_enabled, configured: integrationStatus().ai.configured },
    settings,
  };
}
