import { route, csvResponse } from "@/lib/api";
import { campaignMetricsList } from "@/lib/analytics";
import { toCsv } from "@/lib/utils";

export const GET = route("analytics:view", async ({ req }) => {
  const sp = req.nextUrl.searchParams;
  const list = await campaignMetricsList({ from: sp.get("from") || undefined, to: sp.get("to") || undefined, channel: sp.get("channel") || undefined });
  const headers = ["Campaign ID", "Name", "Channel", "Status", "Simulated", "Launched (UTC)", "Recipients", "Skipped", "Pending", "Accepted by provider", "Delivered", "Read", "Failed", "Bounced", "Complaints", "Unsubscribed after", "Delivery rate"];
  const rows = list.map((c) => [
    c.id, c.name, c.channel, c.status, c.isSimulated ? "yes" : "no", c.launchedAt, c.metrics.total, c.metrics.skipped, c.metrics.pending,
    c.metrics.accepted, c.metrics.delivered, c.metrics.read, c.metrics.failed, c.metrics.bounced, c.metrics.complained, c.metrics.unsubscribed ?? 0,
    c.metrics.accepted ? `${((c.metrics.delivered / c.metrics.accepted) * 100).toFixed(1)}%` : "",
  ]);
  return csvResponse("campaign-report.csv", toCsv(headers, rows));
});
