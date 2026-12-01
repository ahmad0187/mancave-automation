import { route, intParam } from "@/lib/api";
import { query, queryOne } from "@/lib/db";

const STATUSES = new Set(["pending", "processing", "retry", "sent", "delivered", "read", "failed", "bounced", "complained", "skipped", "cancelled", "simulated"]);

export const GET = route<{ id: string }>("campaigns:view", async ({ req, params }) => {
  const id = intParam(params.id);
  const sp = req.nextUrl.searchParams;
  const status = sp.get("status") || "";
  const page = Math.max(1, Number(sp.get("page") || 1));
  const size = 50;
  const where = ["cr.campaign_id = ?"];
  const p: (string | number)[] = [id];
  if (STATUSES.has(status)) {
    where.push("cr.status = ?");
    p.push(status);
  }
  const total = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM campaign_recipients cr WHERE ${where.join(" AND ")}`, p);
  const rows = await query(
    `SELECT cr.id, cr.customer_id, cu.full_name, cr.destination, cr.status, cr.skip_reason, cr.attempts, cr.last_error, cr.last_error_code,
            cr.next_attempt_at, cr.sent_at, cr.delivered_at, cr.read_at, cr.failed_at
       FROM campaign_recipients cr LEFT JOIN customers cu ON cu.id = cr.customer_id
      WHERE ${where.join(" AND ")} ORDER BY cr.id LIMIT ? OFFSET ?`,
    [...p, size, (page - 1) * size],
  );
  return { rows, total: Number(total?.n ?? 0), page, pages: Math.max(1, Math.ceil(Number(total?.n ?? 0) / size)) };
});
