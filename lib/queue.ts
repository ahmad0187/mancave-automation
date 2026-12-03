import "server-only";
import crypto from "node:crypto";
import { execute, query, queryOne, parseJson } from "./db";
import { config, env } from "./env";
import { exclusionReason, type Channel } from "./consent";
import { customerToData } from "./personalize";
import { renderEmail, renderWhatsApp, whatsappParams } from "./templates";
import { sendEmail } from "./providers/resend";
import { sendTemplate } from "./providers/whatsapp";
import type { SendResult } from "./providers/types";
import { unsubscribeUrl } from "./unsubscribe";
import { getSettings } from "./settings";
import { pruneSessions } from "./auth/session";
import { pruneRateLimits } from "./auth/rate-limit";

/** Delay before retry n (1-based): 2, 4, 8, 16, 32… minutes, capped at 6 hours, ±20% jitter. */
export function backoffMinutes(attempt: number): number {
  const base = Math.min(360, 2 ** Math.max(1, attempt));
  return Math.round(base * (0.8 + Math.random() * 0.4) * 10) / 10;
}

type ClaimedRow = {
  id: number;
  campaign_id: number;
  customer_id: number | null;
  attempts: number;
  channel: Channel;
  campaign_status: string;
  content_snapshot: unknown;
  first_name: string | null;
  last_name: string | null;
  full_name: string | null;
  email: string | null;
  email_normalized: string | null;
  phone: string | null;
  whatsapp_number: string | null;
  city: string | null;
};

export type RunStats = { runId: string; claimed: number; sent: number; simulated: number; failed: number; retried: number; skipped: number; recovered: number; activated: number; completed: number; stoppedEarly: boolean };

/**
 * One bounded queue run. Safe to execute concurrently and repeatedly:
 *  - recipients are claimed with a single atomic UPDATE … LIMIT tagged with a run id
 *  - consent and suppression are re-checked immediately before each send
 *  - email sends carry an idempotency key per recipient
 *  - WhatsApp has no idempotency key, so a send interrupted mid-flight is never
 *    blindly retried (it is flagged for manual review instead of risking a duplicate)
 */
export async function processQueue(): Promise<RunStats> {
  const { batchSize, timeBudgetMs, maxAttempts } = config.queue();
  const runId = crypto.randomUUID();
  const started = Date.now();
  const stats: RunStats = { runId, claimed: 0, sent: 0, simulated: 0, failed: 0, retried: 0, skipped: 0, recovered: 0, activated: 0, completed: 0, stoppedEarly: false };
  await execute("INSERT INTO cron_runs (run_id, started_at) VALUES (?, UTC_TIMESTAMP())", [runId]);

  try {
    // 1. Recover locks abandoned by a crashed/timed-out run (older than 10 minutes).
    const r1 = await execute(
      `UPDATE campaign_recipients cr JOIN campaigns c ON c.id = cr.campaign_id
          SET cr.status = IF(c.channel = 'email', 'retry', 'failed'),
              cr.next_attempt_at = UTC_TIMESTAMP(),
              cr.failed_at = IF(c.channel = 'email', NULL, UTC_TIMESTAMP()),
              cr.last_error = IF(c.channel = 'email', 'Previous attempt was interrupted; retrying with the same idempotency key',
                  'Send was interrupted and may or may not have reached the customer. Not retried automatically to avoid a duplicate WhatsApp message.'),
              cr.last_error_code = 'interrupted', cr.locked_by = NULL, cr.locked_at = NULL
        WHERE cr.status = 'processing' AND cr.locked_at < UTC_TIMESTAMP() - INTERVAL 10 MINUTE`,
    );
    stats.recovered = r1.affectedRows;

    // 2. Activate due campaigns.
    const r2 = await execute(
      `UPDATE campaigns SET status = 'running', started_at = COALESCE(started_at, UTC_TIMESTAMP())
        WHERE status IN ('queued','scheduled') AND (scheduled_at IS NULL OR scheduled_at <= UTC_TIMESTAMP())`,
    );
    stats.activated = r2.affectedRows;

    // 3. Claim and send in small slices until the batch size or time budget is used.
    const settings = await getSettings();
    const postal = env().EMAIL_POSTAL_ADDRESS;
    while (stats.claimed < batchSize) {
      if (Date.now() - started > timeBudgetMs) {
        stats.stoppedEarly = true;
        break;
      }
      const slice = Math.min(10, batchSize - stats.claimed);
      const claim = await execute(
        `UPDATE campaign_recipients SET status = 'processing', locked_by = ?, locked_at = UTC_TIMESTAMP(), attempts = attempts + 1
          WHERE status IN ('pending','retry')
            AND (next_attempt_at IS NULL OR next_attempt_at <= UTC_TIMESTAMP())
            AND campaign_id IN (SELECT id FROM campaigns WHERE status = 'running')
          ORDER BY campaign_id, id LIMIT ?`,
        [runId, slice],
      );
      if (!claim.affectedRows) break;
      const rows = await query<ClaimedRow>(
        `SELECT cr.id, cr.campaign_id, cr.customer_id, cr.attempts, c.channel, c.status AS campaign_status, c.content_snapshot,
                cu.first_name, cu.last_name, cu.full_name, cu.email, cu.email_normalized, cu.phone, cu.whatsapp_number, cu.city
           FROM campaign_recipients cr
           JOIN campaigns c ON c.id = cr.campaign_id
           LEFT JOIN customers cu ON cu.id = cr.customer_id
          WHERE cr.locked_by = ? AND cr.status = 'processing'`,
        [runId],
      );
      stats.claimed += rows.length;
      for (const row of rows) {
        if (Date.now() - started > timeBudgetMs) {
          // Release untouched claims so the next run picks them up.
          await execute("UPDATE campaign_recipients SET status = 'pending', attempts = attempts - 1, locked_by = NULL, locked_at = NULL WHERE id = ? AND locked_by = ?", [row.id, runId]);
          stats.stoppedEarly = true;
          continue;
        }
        await processOne(row, runId, maxAttempts, stats, settings.workspace_name, settings.default_sender_name, settings.default_reply_to, postal);
      }
    }

    // 4. Complete campaigns with nothing left to do.
    const r4 = await execute(
      `UPDATE campaigns c SET c.status = 'completed', c.completed_at = UTC_TIMESTAMP()
        WHERE c.status = 'running'
          AND NOT EXISTS (SELECT 1 FROM campaign_recipients cr WHERE cr.campaign_id = c.id AND cr.status IN ('pending','retry','processing'))`,
    );
    stats.completed = r4.affectedRows;

    // 5. Light housekeeping.
    if (Math.random() < 0.1) {
      await pruneSessions().catch(() => {});
      await pruneRateLimits().catch(() => {});
      await execute("DELETE FROM cron_runs WHERE started_at < UTC_TIMESTAMP() - INTERVAL 30 DAY").catch(() => {});
    }
    await execute("UPDATE cron_runs SET finished_at = UTC_TIMESTAMP(), claimed = ?, sent = ?, failed = ?, retried = ?, skipped = ? WHERE run_id = ?", [
      stats.claimed,
      stats.sent + stats.simulated,
      stats.failed,
      stats.retried,
      stats.skipped,
      runId,
    ]);
  } catch (err) {
    await execute("UPDATE cron_runs SET finished_at = UTC_TIMESTAMP(), error = ? WHERE run_id = ?", [String((err as Error).message).slice(0, 1000), runId]).catch(() => {});
    // Free anything this run still holds.
    await execute("UPDATE campaign_recipients SET status = 'pending', attempts = GREATEST(attempts - 1, 0), locked_by = NULL, locked_at = NULL WHERE locked_by = ? AND status = 'processing'", [runId]).catch(() => {});
    throw err;
  }
  return stats;
}

async function finish(rowId: number, runId: string, fields: Record<string, unknown>) {
  const keys = Object.keys(fields);
  await execute(
    `UPDATE campaign_recipients SET ${keys.map((k) => `${k} = ?`).join(", ")}, locked_by = NULL, locked_at = NULL WHERE id = ? AND locked_by = ?`,
    [...keys.map((k) => fields[k] as string | number | Date | null), rowId, runId],
  );
}

async function processOne(row: ClaimedRow, runId: string, maxAttempts: number, stats: RunStats, workspace: string, fromName: string, replyTo: string, postal?: string) {
  // Campaign paused/cancelled after the claim → put the recipient back.
  if (row.campaign_status !== "running") {
    await finish(row.id, runId, { status: row.campaign_status === "cancelled" ? "cancelled" : "pending", attempts: Math.max(0, row.attempts - 1) });
    return;
  }
  if (!row.customer_id) {
    await finish(row.id, runId, { status: "skipped", skip_reason: "Customer was deleted" });
    stats.skipped++;
    return;
  }
  // Consent + suppression re-check immediately before sending.
  const reason = await exclusionReason(row.customer_id, row.channel);
  if (reason) {
    await finish(row.id, runId, { status: "skipped", skip_reason: `${reason} (checked at send time)` });
    stats.skipped++;
    return;
  }

  const snap = parseJson<Record<string, unknown>>(row.content_snapshot, {});
  const data = { ...customerToData(row), unsubscribe_url: unsubscribeUrl(row.customer_id) };
  let result: SendResult;
  let to: string;
  let subject: string | null = null;
  let bodyText: string;

  if (row.channel === "email") {
    to = row.email_normalized!;
    const r = renderEmail({ subject: String(snap.subject ?? ""), body: String(snap.body ?? ""), html_body: String(snap.html_body ?? "") || null }, data, { workspace, postalAddress: postal });
    subject = r.subject;
    bodyText = r.text;
    result = await sendEmail({
      to,
      subject: r.subject,
      html: r.html,
      text: r.text,
      fromName: String(snap.fromName || fromName),
      replyTo: String(snap.replyTo || replyTo || ""),
      unsubscribeUrl: data.unsubscribe_url,
      idempotencyKey: `campaign-recipient-${row.id}`,
      tags: { campaign_id: String(row.campaign_id), recipient_id: String(row.id) },
    });
  } else {
    to = row.whatsapp_number!;
    const mapping = (snap.mapping as string[]) ?? [];
    bodyText = renderWhatsApp(String(snap.body ?? ""), mapping, data);
    result = await sendTemplate({ to, templateName: String(snap.templateName), language: String(snap.language), bodyParams: whatsappParams(mapping, data), headerImageUrl: snap.headerImageUrl ? String(snap.headerImageUrl) : undefined });
  }

  if (result.ok) {
    const msg = await execute(
      `INSERT INTO messages (channel, direction, provider, provider_message_id, customer_id, campaign_id, campaign_recipient_id, to_address, subject, body, status, sent_at)
       VALUES (?, 'outbound', ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      [row.channel, result.simulated ? "simulated" : row.channel === "email" ? "resend" : "whatsapp", result.providerMessageId, row.customer_id, row.campaign_id, row.id, to, subject, bodyText.slice(0, 60000), result.simulated ? "simulated" : "sent"],
    );
    await finish(row.id, runId, {
      status: result.simulated ? "simulated" : "sent",
      provider_message_id: result.providerMessageId,
      message_id: msg.insertId,
      sent_at: new Date(),
      last_error: null,
      last_error_code: null,
      destination: to,
    });
    if (result.simulated) stats.simulated++;
    else stats.sent++;
    return;
  }

  if (result.kind === "fatal") {
    // Configuration problem (bad token, unverified domain…): pause the campaign and release the recipient.
    await finish(row.id, runId, { status: "pending", attempts: Math.max(0, row.attempts - 1), last_error: `Campaign paused: ${result.message}`.slice(0, 1000), last_error_code: result.code });
    await execute("UPDATE campaigns SET status = 'paused' WHERE id = ? AND status = 'running'", [row.campaign_id]);
    await execute("INSERT INTO audit_logs (action, entity_type, entity_id, details) VALUES ('campaign.auto_paused', 'campaign', ?, ?)", [
      String(row.campaign_id),
      JSON.stringify({ code: result.code, message: result.message }),
    ]);
    stats.retried++;
    return;
  }
  if (result.kind === "transient" && row.attempts < maxAttempts) {
    const mins = backoffMinutes(row.attempts);
    await execute(
      "UPDATE campaign_recipients SET status = 'retry', next_attempt_at = UTC_TIMESTAMP() + INTERVAL ? SECOND, last_error = ?, last_error_code = ?, locked_by = NULL, locked_at = NULL WHERE id = ? AND locked_by = ?",
      [Math.round(mins * 60), result.message.slice(0, 1000), result.code, row.id, runId],
    );
    stats.retried++;
    return;
  }
  await finish(row.id, runId, {
    status: "failed",
    failed_at: new Date(),
    last_error: (result.kind === "transient" ? `Gave up after ${row.attempts} attempts: ${result.message}` : result.message).slice(0, 1000),
    last_error_code: result.code,
  });
  stats.failed++;
}

export async function queueHealth() {
  const last = await queryOne<{ started_at: Date; finished_at: Date | null; error: string | null }>("SELECT started_at, finished_at, error FROM cron_runs ORDER BY id DESC LIMIT 1");
  const pending = await queryOne<{ n: number }>(
    "SELECT COUNT(*) AS n FROM campaign_recipients cr JOIN campaigns c ON c.id = cr.campaign_id WHERE cr.status IN ('pending','retry','processing') AND c.status IN ('running','queued','scheduled')",
  );
  return { lastRun: last, pending: Number(pending?.n ?? 0) };
}
