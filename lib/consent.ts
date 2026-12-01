import "server-only";
import { execute, queryOne, type DbConn, pool } from "./db";
import { customerActivity } from "./audit";

export type Channel = "whatsapp" | "email";
export type ConsentStatus = "granted" | "revoked" | "unknown";

/**
 * SQL conditions (customer alias `c`) a customer must satisfy to receive a
 * marketing message on a channel. Used for counting, launching, and the final
 * pre-send check — one definition, so the three never disagree.
 */
export function eligibilityConditions(channel: Channel): string {
  if (channel === "whatsapp") {
    return `c.status <> 'do_not_contact'
      AND c.whatsapp_opted_out = 0
      AND c.whatsapp_number IS NOT NULL AND c.whatsapp_number <> ''
      AND EXISTS (SELECT 1 FROM customer_consents cc WHERE cc.customer_id = c.id AND cc.channel = 'whatsapp' AND cc.status = 'granted')
      AND NOT EXISTS (SELECT 1 FROM suppression_list s WHERE s.channel = 'whatsapp' AND s.value = c.whatsapp_number)`;
  }
  return `c.status <> 'do_not_contact'
      AND c.email_unsubscribed = 0
      AND c.email_normalized IS NOT NULL AND c.email_normalized <> ''
      AND EXISTS (SELECT 1 FROM customer_consents cc WHERE cc.customer_id = c.id AND cc.channel = 'email' AND cc.status = 'granted')
      AND NOT EXISTS (SELECT 1 FROM suppression_list s WHERE s.channel = 'email' AND s.value = c.email_normalized)`;
}

/** SQL CASE expression (customer alias `c`) naming why a customer is excluded, or NULL if eligible. */
export function exclusionReasonSql(channel: Channel): string {
  if (channel === "whatsapp") {
    return `CASE
      WHEN c.status = 'do_not_contact' THEN 'Customer is marked Do not contact'
      WHEN c.whatsapp_opted_out = 1 THEN 'Opted out of WhatsApp'
      WHEN c.whatsapp_number IS NULL OR c.whatsapp_number = '' THEN 'No WhatsApp number'
      WHEN NOT EXISTS (SELECT 1 FROM customer_consents cc WHERE cc.customer_id = c.id AND cc.channel = 'whatsapp' AND cc.status = 'granted') THEN 'No WhatsApp marketing consent'
      WHEN EXISTS (SELECT 1 FROM suppression_list s WHERE s.channel = 'whatsapp' AND s.value = c.whatsapp_number) THEN 'Number is on the WhatsApp suppression list'
      ELSE NULL END`;
  }
  return `CASE
      WHEN c.status = 'do_not_contact' THEN 'Customer is marked Do not contact'
      WHEN c.email_unsubscribed = 1 THEN 'Unsubscribed from email'
      WHEN c.email_normalized IS NULL OR c.email_normalized = '' THEN 'No email address'
      WHEN NOT EXISTS (SELECT 1 FROM customer_consents cc WHERE cc.customer_id = c.id AND cc.channel = 'email' AND cc.status = 'granted') THEN 'No email marketing consent'
      WHEN EXISTS (SELECT 1 FROM suppression_list s WHERE s.channel = 'email' AND s.value = c.email_normalized) THEN 'Address is on the email suppression list'
      ELSE NULL END`;
}

/** Final pre-send check for one customer. Returns null when sending is allowed. */
export async function exclusionReason(customerId: number, channel: Channel, conn: DbConn = pool()): Promise<string | null> {
  const row = await queryOne<{ reason: string | null }>(
    `SELECT ${exclusionReasonSql(channel)} AS reason FROM customers c WHERE c.id = ?`,
    [customerId],
    conn,
  );
  if (!row) return "Customer no longer exists";
  return row.reason;
}

export async function setConsent(
  customerId: number,
  channel: Channel,
  status: ConsentStatus,
  opts: { source?: string | null; evidence?: string | null; userId?: number | null; grantedAt?: Date | null },
  conn: DbConn = pool(),
): Promise<boolean> {
  const current = await queryOne<{ status: ConsentStatus }>(
    "SELECT status FROM customer_consents WHERE customer_id = ? AND channel = ?",
    [customerId, channel],
    conn,
  );
  if (current?.status === status && status !== "granted") return false;
  await execute(
    `INSERT INTO customer_consents (customer_id, channel, status, source, evidence, granted_at, revoked_at, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE status = VALUES(status), source = VALUES(source), evidence = VALUES(evidence),
       granted_at = IF(VALUES(status) = 'granted', VALUES(granted_at), granted_at),
       revoked_at = IF(VALUES(status) = 'revoked', VALUES(revoked_at), revoked_at),
       updated_by = VALUES(updated_by)`,
    [
      customerId,
      channel,
      status,
      opts.source?.slice(0, 255) ?? null,
      opts.evidence?.slice(0, 1000) ?? null,
      status === "granted" ? (opts.grantedAt ?? new Date()) : null,
      status === "revoked" ? new Date() : null,
      opts.userId ?? null,
    ],
    conn,
  );
  if (current?.status !== status) {
    await customerActivity(
      customerId,
      "consent",
      `${channel === "whatsapp" ? "WhatsApp" : "Email"} marketing consent ${status === "granted" ? "granted" : status === "revoked" ? "revoked" : "cleared"}${opts.source ? ` (source: ${opts.source})` : ""}`,
      { userId: opts.userId },
      conn,
    );
  }
  return true;
}

/**
 * Customer-initiated opt-out (STOP reply, unsubscribe link, complaint) or a
 * hard bounce. Takes effect immediately: flag, consent revoked, suppression.
 */
export async function optOut(
  customerId: number | null,
  channel: Channel,
  value: string,
  reason: "unsubscribed" | "bounced" | "complained" | "opt_out" | "manual",
  source: string,
  opts: { userId?: number | null } = {},
  conn: DbConn = pool(),
): Promise<void> {
  if (value) {
    await execute(
      "INSERT IGNORE INTO suppression_list (channel, value, reason, source, customer_id, created_by) VALUES (?, ?, ?, ?, ?, ?)",
      [channel, value, reason, source.slice(0, 255), customerId, opts.userId ?? null],
      conn,
    );
  }
  if (!customerId) return;
  if (channel === "whatsapp") {
    await execute(
      "UPDATE customers SET whatsapp_opted_out = 1, whatsapp_opted_out_at = COALESCE(whatsapp_opted_out_at, UTC_TIMESTAMP()) WHERE id = ?",
      [customerId],
      conn,
    );
  } else if (reason === "unsubscribed" || reason === "complained" || reason === "opt_out" || reason === "manual") {
    await execute(
      "UPDATE customers SET email_unsubscribed = 1, email_unsubscribed_at = COALESCE(email_unsubscribed_at, UTC_TIMESTAMP()) WHERE id = ?",
      [customerId],
      conn,
    );
  }
  if (reason !== "bounced") {
    await setConsent(customerId, channel, "revoked", { source, userId: opts.userId }, conn);
  } else {
    await customerActivity(customerId, "suppression", `Email address suppressed after a hard bounce (${source})`, {}, conn);
  }
}

/** Admin re-enables a previously opted-out channel; requires documented new consent. */
export async function clearOptOut(
  customerId: number,
  channel: Channel,
  source: string,
  evidence: string,
  userId: number,
  conn: DbConn = pool(),
): Promise<void> {
  const c = await queryOne<{ whatsapp_number: string | null; email_normalized: string | null }>(
    "SELECT whatsapp_number, email_normalized FROM customers WHERE id = ?",
    [customerId],
    conn,
  );
  if (!c) return;
  const value = channel === "whatsapp" ? c.whatsapp_number : c.email_normalized;
  if (value) await execute("DELETE FROM suppression_list WHERE channel = ? AND value = ?", [channel, value], conn);
  if (channel === "whatsapp") {
    await execute("UPDATE customers SET whatsapp_opted_out = 0, whatsapp_opted_out_at = NULL WHERE id = ?", [customerId], conn);
  } else {
    await execute("UPDATE customers SET email_unsubscribed = 0, email_unsubscribed_at = NULL WHERE id = ?", [customerId], conn);
  }
  await setConsent(customerId, channel, "granted", { source, evidence, userId }, conn);
  await customerActivity(customerId, "consent", `${channel} opt-out cleared after new consent was documented`, { userId }, conn);
}

const STOP_WORDS = new Set(["stop", "unsubscribe", "stop all", "opt out", "optout", "cancel", "end", "quit", "remove me", "رکو", "بند کرو"]);

export function isStopMessage(text: string | null | undefined): boolean {
  if (!text) return false;
  return STOP_WORDS.has(text.trim().toLowerCase().replace(/[.!]+$/, ""));
}
