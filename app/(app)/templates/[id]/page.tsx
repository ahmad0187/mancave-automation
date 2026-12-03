import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getTemplate, headerImageUrl } from "@/lib/templates";
import { getSettings } from "@/lib/settings";
import { integrationStatus } from "@/lib/env";
import { PageHeader } from "@/components/ui/misc";
import { TemplateEditor } from "@/components/templates/template-editor";

export const metadata = { title: "Edit template" };

export default async function EditTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser("templates:edit");
  const id = Number((await params).id);
  const t = Number.isInteger(id) && id > 0 ? await getTemplate(id) : null;
  if (!t) notFound();
  const s = await getSettings();
  return (
    <>
      <PageHeader title={t.name} description={t.channel === "whatsapp" ? `Meta template ${t.meta_template_name ?? "—"} (${t.meta_language ?? "—"})` : "Email template"} />
      <TemplateEditor
        id={id}
        metaStatus={t.channel === "whatsapp" ? t.meta_status : undefined}
        initialImageUrl={await headerImageUrl(t)}
        ai={{ enabled: s.ai_enabled, configured: integrationStatus().ai.configured }}
        initial={{
          name: t.name,
          description: t.description ?? "",
          channel: t.channel,
          status: t.status,
          subject: t.subject ?? "",
          body: t.body,
          html_body: t.html_body ?? "",
          meta_template_name: t.meta_template_name ?? "",
          meta_language: t.meta_language ?? "en_US",
          meta_category: t.meta_category ?? "MARKETING",
          meta_param_mapping: t.meta_param_mapping,
          header_type: t.header_type ?? "NONE",
          header_media_id: t.header_media_id ?? null,
        }}
      />
    </>
  );
}
