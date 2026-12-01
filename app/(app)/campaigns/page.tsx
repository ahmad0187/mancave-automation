import Link from "next/link";
import { Megaphone, Plus } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { query } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { CampaignStatus, ChannelBadge } from "@/components/status";
import { formatDateTime, formatNumber } from "@/lib/utils";

export const metadata = { title: "Campaigns" };

export default async function CampaignsPage() {
  const user = await requireUser("campaigns:view");
  const { timezone } = await getSettings();
  const rows = await query<Record<string, unknown>>(
    `SELECT c.id, c.name, c.channel, c.status, c.is_simulated, c.scheduled_at, c.launched_at, c.created_at, c.eligible_count,
            (SELECT COUNT(*) FROM campaign_recipients cr WHERE cr.campaign_id = c.id AND cr.provider_message_id IS NOT NULL AND cr.status <> 'simulated') AS accepted,
            (SELECT COUNT(*) FROM campaign_recipients cr WHERE cr.campaign_id = c.id AND cr.status IN ('delivered','read')) AS delivered
       FROM campaigns c ORDER BY c.id DESC LIMIT 200`,
  );
  return (
    <>
      <PageHeader title="Campaigns" description="WhatsApp and email campaigns for Man Cave." actions={can(user.role, "campaigns:edit") && <Button asChild><Link href="/campaigns/new"><Plus /> New campaign</Link></Button>} />
      <Card>
        {rows.length === 0 ? (
          <div className="p-6"><EmptyState icon={Megaphone} title="No campaigns yet" description="Create a draft, preview it, send yourself a test, then launch to customers who gave consent." action={can(user.role, "campaigns:edit") && <Button asChild><Link href="/campaigns/new">Create campaign</Link></Button>} /></div>
        ) : (
          <Table>
            <THead><TR><TH>Campaign</TH><TH>Channel</TH><TH>Status</TH><TH className="text-right">Eligible</TH><TH className="text-right">Accepted</TH><TH className="text-right">Delivered</TH><TH>Send time</TH></TR></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={String(r.id)}>
                  <TD><Link href={`/campaigns/${r.id}`} className="font-medium hover:underline">{String(r.name)}</Link>{Number(r.is_simulated) === 1 && <span className="ml-2 text-xs text-[color:oklch(0.6_0.14_70)]">simulated</span>}</TD>
                  <TD><ChannelBadge channel={String(r.channel)} /></TD>
                  <TD><CampaignStatus status={String(r.status)} /></TD>
                  <TD className="text-right tabular-nums">{r.status === "draft" ? "—" : formatNumber(Number(r.eligible_count))}</TD>
                  <TD className="text-right tabular-nums">{formatNumber(Number(r.accepted))}</TD>
                  <TD className="text-right tabular-nums">{formatNumber(Number(r.delivered))}</TD>
                  <TD className="text-xs text-muted-foreground">{r.status === "draft" ? `Created ${formatDateTime(r.created_at as Date, timezone)}` : formatDateTime((r.scheduled_at ?? r.launched_at) as Date, timezone)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
