import { requireUser } from "@/lib/auth/session";
import { campaignEditorData } from "@/lib/campaign-page-data";
import { PageHeader } from "@/components/ui/misc";
import { CampaignEditor } from "@/components/campaigns/campaign-editor";

export const metadata = { title: "New campaign" };

export default async function NewCampaignPage({ searchParams }: { searchParams: Promise<{ channel?: string; segment?: string }> }) {
  await requireUser("campaigns:edit");
  const sp = await searchParams;
  const { segments, templates, ai } = await campaignEditorData();
  return (
    <>
      <PageHeader title="New campaign" description="Create a draft. You can preview, test and review recipients before anything is sent." />
      <CampaignEditor
        segments={segments}
        templates={templates}
        ai={ai}
        initial={{ name: "", description: "", channel: sp.channel === "email" ? "email" : "whatsapp", audience_type: "segment", segment_id: sp.segment ? Number(sp.segment) : null, customer_ids: [], template_id: null, subject: "", body: "", html_body: "" }}
      />
    </>
  );
}
