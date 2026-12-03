import { requireUser } from "@/lib/auth/session";
import { getSettings } from "@/lib/settings";
import { integrationStatus } from "@/lib/env";
import { PageHeader } from "@/components/ui/misc";
import { TemplateEditor } from "@/components/templates/template-editor";

export const metadata = { title: "New template" };

export default async function NewTemplatePage({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  await requireUser("templates:edit");
  const sp = await searchParams;
  const s = await getSettings();
  return (
    <>
      <PageHeader title="New template" />
      <TemplateEditor
        ai={{ enabled: s.ai_enabled, configured: integrationStatus().ai.configured }}
        initial={{ name: "", description: "", channel: sp.channel === "email" ? "email" : "whatsapp", status: "active", subject: "", body: "", html_body: "", meta_template_name: "", meta_language: "en_US", meta_category: "MARKETING", meta_param_mapping: [], header_type: "NONE", header_media_id: null }}
      />
    </>
  );
}
