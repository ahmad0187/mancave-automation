import "server-only";
import { query, queryOne, placeholders, type Param } from "./db";

export const RECIPIENT_METRICS_SQL = `
  COUNT(*) AS total,
  SUM(cr.status = 'skipped') AS skipped,
  SUM(cr.status = 'cancelled') AS cancelled,
  SUM(cr.status IN ('pending','retry','processing')) AS pending,
  SUM(cr.provider_message_id IS NOT NULL AND cr.status <> 'simulated') AS accepted,
  SUM(cr.status IN ('delivered','read','complained') AND cr.delivered_at IS NOT NULL) AS delivered,
  SUM(cr.status = 'read') AS \`read\`,
  SUM(cr.status = 'failed') AS failed,
  SUM(cr.status = 'bounced') AS bounced,
  SUM(cr.status = 'complained') AS complained,
  SUM(cr.status = 'simulated') AS simulated`;

export type Metrics = {
  total: number;
  skipped: number;
  cancelled: number;
  pending: number;
  accepted: number;
  delivered: number;
  read: number;
  failed: number;
  bounced: number;
  complained: number;
  simulated: number;
  unsubscribed?: number;
};

export function toMetrics(r: Record<string, unknown> | null | undefined): Metrics {
  const n = (k: string) => Number(r?.[k] ?? 0);
  return {
    total: n("total"),
    skipped: n("skipped"),
    cancelled: n("cancelled"),
    pending: n("pending"),
    accepted: n("accepted"),
    delivered: n("delivered"),
    read: n("read"),
    failed: n("failed"),
    bounced: n("bounced"),
    complained: n("complained"),
    simulated: n("simulated"),
    unsubscribed: r && "unsubscribed" in r ? n("unsubscribed") : undefined,
  };
}

export async function dashboardStats() {
  const c = await queryOne<Record<string, unknown>>(
    `SELECT COUNT(*) AS customers,
       (SELECT COUNT(*) FROM customer_consents WHERE channel = 'whatsapp' AND status = 'granted') AS wa_consent,
       (SELECT COUNT(*) FROM customer_consents WHERE channel = 'email' AND status = 'granted') AS email_consent,
       (SELECT COUNT(*) FROM campaigns) AS campaigns,
       (SELECT COUNT(*) FROM campaigns WHERE status IN ('scheduled','queued','running')) AS active_campaigns
     FROM customers`,
  );
  const byChannel = await query<Record<string, unknown> & { channel: string }>(
    `SELECT c.channel, ${RECIPIENT_METRICS_SQL}
       FROM campaign_recipients cr JOIN campaigns c ON c.id = cr.campaign_id GROUP BY c.channel`,
  );
  const wa = toMetrics(byChannel.find((r) => r.channel === "whatsapp"));
  const em = toMetrics(byChannel.find((r) => r.channel === "email"));
  return {
    customers: Number(c?.customers ?? 0),
    whatsappConsent: Number(c?.wa_consent ?? 0),
    emailConsent: Number(c?.email_consent ?? 0),
    campaigns: Number(c?.campaigns ?? 0),
    activeCampaigns: Number(c?.active_campaigns ?? 0),
    whatsapp: wa,
    email: em,
  };
}

export async function campaignMetricsList(filters: { from?: string; to?: string; channel?: string; ids?: number[] } = {}) {
  const cond: string[] = ["c.status <> 'draft'"];
  const params: Param[] = [];
  if (filters.channel === "whatsapp" || filters.channel === "email") {
    cond.push("c.channel = ?");
    params.push(filters.channel);
  }
  if (filters.from) {
    cond.push("c.launched_at >= ?");
    params.push(`${filters.from} 00:00:00`);
  }
  if (filters.to) {
    cond.push("c.launched_at < DATE_ADD(?, INTERVAL 1 DAY)");
    params.push(`${filters.to} 00:00:00`);
  }
  if (filters.ids?.length) {
    cond.push(`c.id IN (${placeholders(filters.ids.length)})`);
    params.push(...filters.ids);
  }
  const rows = await query<Record<string, unknown>>(
    `SELECT c.id, c.name, c.channel, c.status, c.is_simulated, c.launched_at, c.completed_at, ${RECIPIENT_METRICS_SQL},
            SUM(cr.sent_at IS NOT NULL AND ((c.channel = 'email' AND cu.email_unsubscribed_at >= cr.sent_at)
                OR (c.channel = 'whatsapp' AND cu.whatsapp_opted_out_at >= cr.sent_at))) AS unsubscribed
       FROM campaigns c
       LEFT JOIN campaign_recipients cr ON cr.campaign_id = c.id
       LEFT JOIN customers cu ON cu.id = cr.customer_id
      WHERE ${cond.join(" AND ")}
      GROUP BY c.id ORDER BY c.launched_at DESC LIMIT 200`,
    params,
  );
  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    channel: String(r.channel) as "whatsapp" | "email",
    status: String(r.status),
    isSimulated: Number(r.is_simulated) === 1,
    launchedAt: r.launched_at as Date | null,
    completedAt: r.completed_at as Date | null,
    metrics: toMetrics(r),
  }));
}

export async function dailyVolume(days = 14, filters: { from?: string; to?: string; channel?: string } = {}) {
  const cond = ["direction = 'outbound'", "is_test = 0"];
  const params: Param[] = [];
  if (filters.from) {
    cond.push("created_at >= ?");
    params.push(`${filters.from} 00:00:00`);
  } else {
    cond.push("created_at >= UTC_DATE() - INTERVAL ? DAY");
    params.push(days - 1);
  }
  if (filters.to) {
    cond.push("created_at < DATE_ADD(?, INTERVAL 1 DAY)");
    params.push(`${filters.to} 00:00:00`);
  }
  if (filters.channel === "whatsapp" || filters.channel === "email") {
    cond.push("channel = ?");
    params.push(filters.channel);
  }
  const rows = await query<{ day: string; channel: string; n: number; delivered: number }>(
    `SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, channel, COUNT(*) AS n, SUM(status IN ('delivered','read')) AS delivered
       FROM messages WHERE ${cond.join(" AND ")} GROUP BY day, channel ORDER BY day`,
    params,
  );
  return rows.map((r) => ({ day: r.day, channel: r.channel, count: Number(r.n), delivered: Number(r.delivered) }));
}

export async function recentImports(limit = 5) {
  return query<{ id: number; file_name: string; status: string; total_rows: number; created_count: number; updated_count: number; skipped_count: number; invalid_count: number; failed_count: number; created_at: Date }>(
    "SELECT id, file_name, status, total_rows, created_count, updated_count, skipped_count, invalid_count, failed_count, created_at FROM imports ORDER BY id DESC LIMIT ?",
    [limit],
  );
}
