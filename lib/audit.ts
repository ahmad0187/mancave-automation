import "server-only";
import { execute, type DbConn, pool } from "./db";
import type { RequestMeta } from "./request";

export async function audit(
  entry: {
    userId?: number | null;
    action: string;
    entityType?: string;
    entityId?: string | number | null;
    details?: Record<string, unknown>;
    meta?: RequestMeta;
  },
  conn: DbConn = pool(),
): Promise<void> {
  try {
    await execute(
      "INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [
        entry.userId ?? null,
        entry.action,
        entry.entityType ?? null,
        entry.entityId != null ? String(entry.entityId) : null,
        entry.details ? JSON.stringify(entry.details) : null,
        entry.meta?.ip ?? null,
        entry.meta?.userAgent ?? null,
      ],
      conn,
    );
  } catch (err) {
    // Audit failures must never break the user action, but they must be visible in logs.
    console.error("[audit] failed to write audit log", err);
  }
}

export async function customerActivity(
  customerId: number,
  type: string,
  description: string,
  opts: { userId?: number | null; meta?: Record<string, unknown> } = {},
  conn: DbConn = pool(),
): Promise<void> {
  await execute(
    "INSERT INTO customer_activity (customer_id, user_id, activity_type, description, meta) VALUES (?, ?, ?, ?, ?)",
    [customerId, opts.userId ?? null, type, description.slice(0, 500), opts.meta ? JSON.stringify(opts.meta) : null],
    conn,
  );
}
