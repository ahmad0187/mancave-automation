import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getCampaign } from "@/lib/campaigns";
import { campaignEditorData } from "@/lib/campaign-page-data";
import { campaignMetricsList } from "@/lib/analytics";
import { query, placeholders } from "@/lib/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, PageHeader, Progress } from "@/components/ui/misc";
import { CampaignStatus, ChannelBadge } from "@/components/status";
import { CampaignEditor } from "@/components/campaigns/campaign-editor";
import { LaunchPanel } from "@/components/campaigns/launch-panel";
import { CampaignControls } from "@/components/campaigns/campaign-controls";
import { RecipientsTable } from "@/components/campaigns/recipients-table";
import { AutoRefresh } from "@/components/app/auto-refresh";
import { formatDateTime, formatNumber, pct } from "@/lib/utils";

export const metadata = { title: "Campaign" };

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("campaigns:view");
  const id = Number((await params).id);
  const c = Number.isInteger(id) && id > 0 ? await getCampaign(id) : null;
  if (!c) notFound();
  const data = await campaignEditorData();
  const tz = data.settings.timezone;
  const canEdit = can(user.role, "campaigns:edit");
  const canLaunch = can(user.role, "campaigns:launch");

  if (c.status === "draft") {
    const picked = c.customer_ids.length
      ? await query<{ id: number; full_name: string | null; email: string | null; whatsapp_number: string | null }>(`SELECT id, full_name, email, whatsapp_number FROM customers WHERE id IN (${placeholders(Math.min(c.customer_ids.length, 500))})`, c.customer_ids.slice(0, 500))
      : [];
    return (
      <>
        <PageHeader title={c.name} description={<span className="flex items-center gap-2"><CampaignStatus status={c.status} /> <ChannelBadge channel={c.channel} /></span>} actions={<CampaignControls id={id} status={c.status} canEdit={canEdit} canLaunch={canLaunch} />} />
        <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
          {canEdit ? (
            <CampaignEditor
              id={id}
              segments={data.segments}
              templates={data.templates}
              ai={data.ai}
              initialCustomers={picked.map((p) => ({ ...p, id: Number(p.id) }))}
              initial={{ name: c.name, description: c.description ?? "", channel: c.channel, audience_type: c.audience_type, segment_id: c.segment_id, customer_ids: c.customer_ids, template_id: c.template_id, subject: c.subject ?? "", body: c.body ?? "", html_body: c.html_body ?? "" }}
            />
          ) : (
            <Alert tone="info">This campaign is a draft.</Alert>
          )}
          <div>
            <LaunchPanel id={id} name={c.name} channel={c.channel} canLaunch={canLaunch} timezone={tz} version={new Date(c.updated_at).toISOString()} testTo={c.channel === "email" ? data.settings.test_email || user.email : data.settings.test_whatsapp_number || user.phone || ""} />
          </div>
        </div>
      </>
    );
  }

  const [m] = await campaignMetricsList({ ids: [id] });
  const metrics = m?.metrics;
  const sendable = metrics ? metrics.total - metrics.skipped : 0;
  const done = metrics ? sendable - metrics.pending - metrics.cancelled : 0;
  const live = ["scheduled", "queued", "running"].includes(c.status);
  const snap = c.content_snapshot ?? {};
  return (
    <>
      {live && <AutoRefresh seconds={20} />}
      <PageHeader
        title={c.name}
        description={<span className="flex flex-wrap items-center gap-2"><CampaignStatus status={c.status} /> <ChannelBadge channel={c.channel} /> {c.is_simulated ? <span className="text-xs font-medium text-[color:oklch(0.6_0.14_70)]">SIMULATION — no real messages were sent</span> : null}</span>}
        actions={<CampaignControls id={id} status={c.status} canEdit={canEdit} canLaunch={canLaunch} />}
      />
      {c.status === "paused" && <Alert tone="warning" className="mb-4" title="Campaign paused">Sending is on hold. If it was paused automatically, check Settings → Integrations and the recipient errors below, then resume.</Alert>}
      {c.status === "scheduled" && <Alert tone="info" className="mb-4">Scheduled for {formatDateTime(c.scheduled_at, tz)} ({tz}).</Alert>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Eligible recipients", formatNumber(sendable), `${formatNumber(metrics?.skipped)} excluded at launch`],
          ["Accepted by provider", formatNumber(metrics?.accepted), metrics?.simulated ? `${formatNumber(metrics.simulated)} simulated` : "Provider took the message"],
          ["Delivered", formatNumber(metrics?.delivered), `${pct(metrics?.delivered ?? 0, metrics?.accepted ?? 0)} of accepted${c.channel === "whatsapp" ? ` · ${formatNumber(metrics?.read)} read` : ""}`],
          ["Failed", formatNumber((metrics?.failed ?? 0) + (metrics?.bounced ?? 0)), `${formatNumber(metrics?.bounced)} bounced · ${formatNumber(metrics?.complained)} complaints · ${formatNumber(metrics?.unsubscribed)} unsubscribed`],
        ].map(([l, v, s]) => (
          <Card key={l}><CardContent className="grid gap-1 p-5"><span className="text-sm text-muted-foreground">{l}</span><span className="text-2xl font-semibold tabular-nums">{v}</span><span className="text-xs text-muted-foreground">{s}</span></CardContent></Card>
        ))}
      </div>
      <Card className="mt-6">
        <CardHeader><CardTitle>Progress</CardTitle><CardDescription>{formatNumber(done)} of {formatNumber(sendable)} processed · {formatNumber(metrics?.pending)} waiting</CardDescription></CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <Progress value={sendable ? (done / sendable) * 100 : 0} />
          <div className="grid gap-x-6 gap-y-1 text-muted-foreground sm:grid-cols-2 lg:grid-cols-4">
            <span>Launched: {formatDateTime(c.launched_at, tz)}</span>
            <span>Started: {formatDateTime(c.started_at, tz)}</span>
            <span>Completed: {formatDateTime(c.completed_at, tz)}</span>
            <span>Audience: {c.audience_type === "segment" ? c.segment_name ?? "segment" : c.audience_type === "all" ? "All customers" : `${c.customer_ids.length} selected customers`}</span>
          </div>
          {c.channel === "whatsapp" ? (
            <p className="text-muted-foreground">Template: <code>{String(snap.templateName ?? "")}</code> ({String(snap.language ?? "")})</p>
          ) : (
            <p className="text-muted-foreground">Subject: {String(snap.subject ?? "")}</p>
          )}
        </CardContent>
      </Card>
      <Card className="mt-6">
        <CardHeader><CardTitle>Recipients</CardTitle></CardHeader>
        <RecipientsTable id={id} timezone={tz} live={live} />
      </Card>
    </>
  );
}
