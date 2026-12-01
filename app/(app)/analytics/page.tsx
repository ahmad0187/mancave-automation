import Link from "next/link";
import { BarChart3, Download } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { getSettings } from "@/lib/settings";
import { campaignMetricsList, dailyVolume } from "@/lib/analytics";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input, NativeSelect } from "@/components/ui/input";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { CampaignStatus, ChannelBadge } from "@/components/status";
import { VolumeChart } from "@/components/app/volume-chart";
import { formatDateTime, formatNumber, pct } from "@/lib/utils";
import { nowMs, daysAgoIso } from "@/lib/time";

export const metadata = { title: "Analytics" };

const isDate = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; channel?: string }> }) {
  await requireUser("analytics:view");
  const sp = await searchParams;
  const from = isDate(sp.from);
  const to = isDate(sp.to);
  const channel = sp.channel === "whatsapp" || sp.channel === "email" ? sp.channel : undefined;
  const { timezone } = await getSettings();
  const start = from ?? daysAgoIso(29);
  const days = Math.min(92, Math.max(1, Math.round(((to ? new Date(to).getTime() : nowMs()) - new Date(start).getTime()) / 86400_000) + 1));
  const [list, volume] = await Promise.all([campaignMetricsList({ from, to, channel }), dailyVolume(days, { from: start, to, channel })]);
  const t = list.reduce(
    (a, c) => ({ total: a.total + c.metrics.total - c.metrics.skipped, accepted: a.accepted + c.metrics.accepted, delivered: a.delivered + c.metrics.delivered, read: a.read + c.metrics.read, failed: a.failed + c.metrics.failed, bounced: a.bounced + c.metrics.bounced, unsub: a.unsub + (c.metrics.unsubscribed ?? 0), sim: a.sim + c.metrics.simulated }),
    { total: 0, accepted: 0, delivered: 0, read: 0, failed: 0, bounced: 0, unsub: 0, sim: 0 },
  );
  const qs = new URLSearchParams(Object.entries({ from, to, channel }).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <>
      <PageHeader title="Analytics" description="“Accepted” = the provider took the message. “Delivered” and “Read” are confirmed later by provider webhooks." actions={<Button variant="outline" asChild><a href={`/api/analytics/export?${qs}`}><Download /> Export CSV</a></Button>} />
      <form className="mb-6 flex flex-wrap items-end gap-3" method="get">
        <label className="grid gap-1 text-sm">From<Input type="date" name="from" defaultValue={from} /></label>
        <label className="grid gap-1 text-sm">To<Input type="date" name="to" defaultValue={to} /></label>
        <label className="grid gap-1 text-sm">Channel
          <NativeSelect name="channel" defaultValue={channel ?? ""}>
            <option value="">All channels</option>
            <option value="whatsapp">WhatsApp</option>
            <option value="email">Email</option>
          </NativeSelect>
        </label>
        <Button type="submit">Apply</Button>
        {qs && <Button variant="ghost" asChild><Link href="/analytics">Reset</Link></Button>}
      </form>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ["Recipients", t.total, ""],
          ["Accepted by provider", t.accepted, t.sim ? `${formatNumber(t.sim)} simulated (not sent)` : ""],
          ["Delivered", t.delivered, `${pct(t.delivered, t.accepted)} delivery rate`],
          ["Read (WhatsApp)", t.read, `${pct(t.read, t.delivered)} of delivered`],
          ["Failed", t.failed, ""],
          ["Bounced emails", t.bounced, ""],
          ["Unsubscribed after campaign", t.unsub, ""],
          ["Campaigns", list.length, ""],
        ].map(([l, v, s]) => (
          <Card key={l as string}><CardContent className="grid gap-1 p-5"><span className="text-sm text-muted-foreground">{l}</span><span className="text-2xl font-semibold tabular-nums">{formatNumber(v as number)}</span>{s && <span className="text-xs text-muted-foreground">{s}</span>}</CardContent></Card>
        ))}
      </div>
      <Card className="mt-6">
        <CardHeader><CardTitle>Daily volume</CardTitle><CardDescription>Outbound campaign messages (UTC days)</CardDescription></CardHeader>
        <CardContent><VolumeChart data={volume} days={days} from={start} /></CardContent>
      </Card>
      <Card className="mt-6">
        <CardHeader><CardTitle>Campaign comparison</CardTitle></CardHeader>
        {list.length === 0 ? (
          <CardContent><EmptyState icon={BarChart3} title="No launched campaigns in this period" /></CardContent>
        ) : (
          <Table>
            <THead><TR><TH>Campaign</TH><TH>Status</TH><TH className="text-right">Recipients</TH><TH className="text-right">Accepted</TH><TH className="text-right">Delivered</TH><TH className="text-right">Read</TH><TH className="text-right">Failed</TH><TH className="text-right">Bounced</TH><TH className="text-right">Unsub.</TH><TH className="text-right">Delivery %</TH></TR></THead>
            <TBody>
              {list.map((c) => (
                <TR key={c.id}>
                  <TD>
                    <Link href={`/campaigns/${c.id}`} className="font-medium hover:underline">{c.name}</Link>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground"><ChannelBadge channel={c.channel} /> {formatDateTime(c.launchedAt, timezone)} {c.isSimulated && "· simulated"}</div>
                  </TD>
                  <TD><CampaignStatus status={c.status} /></TD>
                  <TD className="text-right tabular-nums">{formatNumber(c.metrics.total - c.metrics.skipped)}</TD>
                  <TD className="text-right tabular-nums">{formatNumber(c.metrics.accepted)}</TD>
                  <TD className="text-right tabular-nums">{formatNumber(c.metrics.delivered)}</TD>
                  <TD className="text-right tabular-nums">{c.channel === "whatsapp" ? formatNumber(c.metrics.read) : "—"}</TD>
                  <TD className="text-right tabular-nums">{formatNumber(c.metrics.failed)}</TD>
                  <TD className="text-right tabular-nums">{c.channel === "email" ? formatNumber(c.metrics.bounced) : "—"}</TD>
                  <TD className="text-right tabular-nums">{formatNumber(c.metrics.unsubscribed)}</TD>
                  <TD className="text-right tabular-nums">{pct(c.metrics.delivered, c.metrics.accepted)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
