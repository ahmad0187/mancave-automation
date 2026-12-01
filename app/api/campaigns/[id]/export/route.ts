import { route, intParam, csvResponse } from "@/lib/api";
import { query } from "@/lib/db";
import { toCsv } from "@/lib/utils";

export const GET = route<{ id: string }>("analytics:view", async ({ params }) => {
  const id = intParam(params.id);
  const rows = await query<Record<string, unknown>>(
    `SELECT cr.customer_id, cu.full_name, cr.destination, cr.status, cr.skip_reason, cr.attempts, cr.provider_message_id,
            cr.sent_at, cr.delivered_at, cr.read_at, cr.failed_at, cr.last_error_code, cr.last_error
       FROM campaign_recipients cr LEFT JOIN customers cu ON cu.id = cr.customer_id WHERE cr.campaign_id = ? ORDER BY cr.id`,
    [id],
  );
  const cols = ["customer_id", "full_name", "destination", "status", "skip_reason", "attempts", "provider_message_id", "sent_at", "delivered_at", "read_at", "failed_at", "last_error_code", "last_error"];
  return csvResponse(`campaign-${id}-results.csv`, toCsv(cols, rows.map((r) => cols.map((c) => r[c]))));
});
