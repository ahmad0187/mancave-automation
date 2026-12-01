import Link from "next/link";
import { Activity, CheckCircle2, Clock, Mail, MessageCircle, Megaphone, Upload, Users, XCircle, Percent } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { getSettings } from "@/lib/settings";
import { dashboardStats, campaignMetricsList, recentImports, dailyVolume } from "@/lib/analytics";
import { queueHealth } from "@/lib/queue";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState, PageHeader } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { CampaignStatus, ChannelBadge } from "@/components/status";
import { VolumeChart } from "@/components/app/volume-chart";
import { formatDateTime, formatNumber, pct } from "@/lib/utils";
import { nowMs, daysAgoIso } from "@/lib/time";

export const metadata = { title: "Dashboard" };

function Stat({ label, value, sub, icon: Icon, tone = "primary" }: { label: string; value: string; sub?: string; icon: React.ElementType; tone?: "primary" | "success" | "destructive" | "warning" }) {
  const toneCls = { primary: "bg-primary/10 text-primary", success: "bg-success/15 text-success", destructive: "bg-destructive/10 text-destructive", warning: "bg-warning/20 text-[color:oklch(0.6_0.14_70)]" }[tone];
  return (
    <Card>
      <CardContent className="flex items-start justify-between gap-3 p-5">
        <div className="grid gap-1">
          <span className="text-sm text-muted-foreground">{label}</span>
          <span className="text-2xl font-semibold tabular-nums">{value}</span>
          {sub && <span className="text-xs text-muted-foreground">{sub}</span>}
        </div>
        <span className={`flex size-9 items-center justify-center rounded-lg ${toneCls}`}>
          <Icon className="size-4" />
        </span>
      </CardContent>
    </Card>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  await requireUser("dashboard:view");
  const sp = await searchParams;
  const [{ timezone }, stats, campaigns, imports, volume, health] = await Promise.all([getSettings(), dashboardStats(), campaignMetricsList(), recentImports(5), dailyVolume(14), queueHealth()]);
  const accepted = stats.whatsapp.accepted + stats.email.accepted;
  const delivered = stats.whatsapp.delivered + stats.email.delivered;
  const failed = stats.whatsapp.failed + stats.email.failed + stats.email.bounced;
  const pending = stats.whatsapp.pending + stats.email.pending;
  const simulated = stats.whatsapp.simulated + stats.email.simulated;
  const lastRunAge = health.lastRun ? (nowMs() - new Date(health.lastRun.started_at).getTime()) / 60000 : null;

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Live figures from your database. “Accepted” means the provider took the message; “Delivered” is confirmed by provider webhooks."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/imports/new"><Upload /> Import customers</Link>
            </Button>
            <Button asChild>
              <Link href="/campaigns/new"><Megaphone /> New campaign</Link>
            </Button>
          </>
        }
      />
      {sp.denied && <Alert tone="warning" className="mb-4">You do not have permission to open that page.</Alert>}
      {health.pending > 0 && (lastRunAge === null || lastRunAge > 10) && (
        <Alert tone="warning" className="mb-4" title="Messages are waiting for the queue processor">
          {formatNumber(health.pending)} message(s) are queued but the cron job has {lastRunAge === null ? "never run" : `not run for ${Math.round(lastRunAge)} minutes`}. Set up the Hostinger cron job described in the README.
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total customers" value={formatNumber(stats.customers)} icon={Users} />
        <Stat label="WhatsApp consent" value={formatNumber(stats.whatsappConsent)} sub={`${pct(stats.whatsappConsent, stats.customers)} of customers`} icon={MessageCircle} tone="success" />
        <Stat label="Email consent" value={formatNumber(stats.emailConsent)} sub={`${pct(stats.emailConsent, stats.customers)} of customers`} icon={Mail} />
        <Stat label="Campaigns" value={formatNumber(stats.campaigns)} sub={`${stats.activeCampaigns} active`} icon={Megaphone} />
        <Stat label="WhatsApp accepted" value={formatNumber(stats.whatsapp.accepted)} sub={`${formatNumber(stats.whatsapp.delivered)} delivered · ${formatNumber(stats.whatsapp.read)} read`} icon={MessageCircle} />
        <Stat label="Emails accepted" value={formatNumber(stats.email.accepted)} sub={`${formatNumber(stats.email.delivered)} delivered`} icon={Mail} />
        <Stat label="Delivered" value={formatNumber(delivered)} sub="Confirmed by webhooks" icon={CheckCircle2} tone="success" />
        <Stat label="Delivery rate" value={pct(delivered, accepted)} sub="Delivered ÷ accepted" icon={Percent} />
        <Stat label="Failed / bounced" value={formatNumber(failed)} icon={XCircle} tone="destructive" />
        <Stat label="Pending" value={formatNumber(pending)} sub="Waiting in the queue" icon={Clock} tone="warning" />
        <Stat label="Simulated" value={formatNumber(simulated)} sub="Not sent — no credentials" icon={Activity} tone="warning" />
        <Stat label="Last queue run" value={lastRunAge === null ? "Never" : lastRunAge < 1 ? "Just now" : `${Math.round(lastRunAge)} min ago`} sub={health.lastRun?.error ? `Error: ${health.lastRun.error.slice(0, 60)}` : undefined} icon={Clock} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Campaign performance</CardTitle>
            <CardDescription>Most recent launched campaigns</CardDescription>
          </CardHeader>
          {campaigns.length === 0 ? (
            <CardContent>
              <EmptyState icon={Megaphone} title="No campaigns launched yet" description="Create a campaign, preview it, send yourself a test, then launch it to an eligible segment." action={<Button asChild><Link href="/campaigns/new">Create campaign</Link></Button>} />
            </CardContent>
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Campaign</TH>
                  <TH>Status</TH>
                  <TH className="text-right">Recipients</TH>
                  <TH className="text-right">Accepted</TH>
                  <TH className="text-right">Delivered</TH>
                  <TH className="text-right">Failed</TH>
                </TR>
              </THead>
              <TBody>
                {campaigns.slice(0, 6).map((c) => (
                  <TR key={c.id}>
                    <TD>
                      <Link href={`/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                        <ChannelBadge channel={c.channel} /> {formatDateTime(c.launchedAt, timezone)} {c.isSimulated && <span className="text-[color:oklch(0.6_0.14_70)]">· simulated</span>}
                      </div>
                    </TD>
                    <TD><CampaignStatus status={c.status} /></TD>
                    <TD className="text-right tabular-nums">{formatNumber(c.metrics.total - c.metrics.skipped)}</TD>
                    <TD className="text-right tabular-nums">{formatNumber(c.metrics.accepted)}</TD>
                    <TD className="text-right tabular-nums">{formatNumber(c.metrics.delivered)} <span className="text-xs text-muted-foreground">{pct(c.metrics.delivered, c.metrics.accepted)}</span></TD>
                    <TD className="text-right tabular-nums">{formatNumber(c.metrics.failed + c.metrics.bounced)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent imports</CardTitle>
          </CardHeader>
          <CardContent>
            {imports.length === 0 ? (
              <EmptyState icon={Upload} title="No imports yet" description="Upload a CSV or Excel customer list." action={<Button size="sm" asChild><Link href="/imports/new">Import customers</Link></Button>} />
            ) : (
              <ul className="divide-y">
                {imports.map((i) => (
                  <li key={i.id} className="py-3">
                    <Link href={`/imports/${i.id}`} className="font-medium hover:underline">{i.file_name}</Link>
                    <div className="text-xs text-muted-foreground">
                      {formatDateTime(i.created_at, timezone)} · {i.status}
                      {i.status === "completed" && ` · ${i.created_count} new, ${i.updated_count} updated, ${i.invalid_count + i.failed_count} errors`}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Messages sent — last 14 days</CardTitle>
          <CardDescription>Campaign and test messages by day (UTC)</CardDescription>
        </CardHeader>
        <CardContent>
          <VolumeChart data={volume} days={14} from={daysAgoIso(13)} />
        </CardContent>
      </Card>
    </>
  );
}
