import "server-only";
import { z } from "zod";
import { execute, query, queryOne, transaction, parseJson, placeholders, type Param, type DbConn, pool } from "./db";
import { buildCustomerWhere, getSegment, segmentFiltersSchema } from "./segments";
import { exclusionReasonSql, type Channel } from "./consent";
import { getTemplate, positionalCount, renderEmail, renderWhatsApp, whatsappParams, headerImageUrl } from "./templates";
import { unknownVariables, SAMPLE_DATA, customerToData, type PersonalizationData } from "./personalize";
import { ApiError } from "./api";
import { integrationStatus, env } from "./env";
import { sendEmail } from "./providers/resend";
import { sendTemplate } from "./providers/whatsapp";
import { getSettings } from "./settings";
import { unsubscribeUrl } from "./unsubscribe";

export const campaignInputSchema = z.object({
  name: z.string().trim().min(1, "Give the campaign a name.").max(150),
  description: z.string().trim().max(1000).default(""),
  channel: z.enum(["whatsapp", "email"]),
  audience_type: z.enum(["segment", "customers", "all"]).default("segment"),
  segment_id: z.number().int().positive().nullable().default(null),
  customer_ids: z.array(z.number().int().positive()).max(5000).default([]),
  template_id: z.number().int().positive().nullable().default(null),
  subject: z.string().trim().max(255).default(""),
  body: z.string().max(20000).default(""),
  html_body: z.string().max(500_000).default(""),
});

export type CampaignInput = z.infer<typeof campaignInputSchema>;

export type CampaignRow = {
  id: number;
  name: string;
  description: string | null;
  channel: Channel;
  status: string;
  template_id: number | null;
  segment_id: number | null;
  customer_ids: number[];
  audience_type: "segment" | "customers" | "all";
  subject: string | null;
  body: string | null;
  html_body: string | null;
  content_snapshot: Record<string, unknown> | null;
  is_simulated: number;
  scheduled_at: Date | null;
  launched_at: Date | null;
  started_at: Date | null;
  completed_at: Date | null;
  cancelled_at: Date | null;
  selected_count: number;
  eligible_count: number;
  excluded_count: number;
  created_at: Date;
  updated_at: Date;
  segment_name?: string | null;
  template_name?: string | null;
};

function hydrate(r: Record<string, unknown>): CampaignRow {
  const ids = parseJson<{ type?: string; ids?: number[] } | number[] | null>(r.customer_ids, null);
  let audience_type: CampaignRow["audience_type"] = "segment";
  let customer_ids: number[] = [];
  if (Array.isArray(ids)) customer_ids = ids;
  else if (ids && typeof ids === "object") {
    customer_ids = ids.ids ?? [];
    audience_type = (ids.type as CampaignRow["audience_type"]) ?? "segment";
  }
  return {
    ...(r as unknown as CampaignRow),
    customer_ids,
    audience_type,
    content_snapshot: parseJson<Record<string, unknown> | null>(r.content_snapshot, null),
  };
}

export async function getCampaign(id: number, conn: DbConn = pool()): Promise<CampaignRow | null> {
  const r = await queryOne<Record<string, unknown>>(
    `SELECT c.*, s.name AS segment_name, t.name AS template_name FROM campaigns c
       LEFT JOIN segments s ON s.id = c.segment_id LEFT JOIN message_templates t ON t.id = c.template_id WHERE c.id = ?`,
    [id],
    conn,
  );
  return r ? hydrate(r) : null;
}

function audienceJson(input: CampaignInput) {
  return JSON.stringify({ type: input.audience_type, ids: input.audience_type === "customers" ? input.customer_ids : [] });
}

export async function createCampaign(input: CampaignInput, userId: number): Promise<number> {
  const res = await execute(
    `INSERT INTO campaigns (name, description, channel, status, template_id, segment_id, customer_ids, subject, body, html_body, created_by)
     VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.name,
      input.description || null,
      input.channel,
      input.template_id,
      input.audience_type === "segment" ? input.segment_id : null,
      audienceJson(input),
      input.subject || null,
      input.body || null,
      input.html_body || null,
      userId,
    ],
  );
  return res.insertId;
}

export async function updateCampaign(id: number, input: CampaignInput): Promise<void> {
  const existing = await getCampaign(id);
  if (!existing) throw new ApiError(404, "Campaign not found.");
  if (existing.status !== "draft") throw new ApiError(409, "Only draft campaigns can be edited.");
  await execute(
    `UPDATE campaigns SET name = ?, description = ?, channel = ?, template_id = ?, segment_id = ?, customer_ids = ?, subject = ?, body = ?, html_body = ?
      WHERE id = ? AND status = 'draft'`,
    [
      input.name,
      input.description || null,
      input.channel,
      input.template_id,
      input.audience_type === "segment" ? input.segment_id : null,
      audienceJson(input),
      input.subject || null,
      input.body || null,
      input.html_body || null,
      id,
    ],
  );
}

/** WHERE clause (alias c) selecting the campaign's audience. */
async function audienceWhere(c: Pick<CampaignRow, "audience_type" | "segment_id" | "customer_ids">): Promise<{ where: string; params: Param[] }> {
  if (c.audience_type === "all") return { where: "1=1", params: [] };
  if (c.audience_type === "customers") {
    if (!c.customer_ids.length) return { where: "1=0", params: [] };
    return { where: `c.id IN (${placeholders(c.customer_ids.length)})`, params: [...c.customer_ids] };
  }
  if (!c.segment_id) return { where: "1=0", params: [] };
  const seg = await getSegment(c.segment_id);
  if (!seg) return { where: "1=0", params: [] };
  return buildCustomerWhere(segmentFiltersSchema.parse(seg.filters));
}

export async function audienceSummary(c: Pick<CampaignRow, "audience_type" | "segment_id" | "customer_ids" | "channel">) {
  const { where, params } = await audienceWhere(c);
  const rows = await query<{ reason: string | null; n: number }>(
    `SELECT reason, COUNT(*) AS n FROM (SELECT ${exclusionReasonSql(c.channel)} AS reason FROM customers c WHERE ${where}) x GROUP BY reason`,
    params,
  );
  let selected = 0,
    eligible = 0;
  const reasons: { reason: string; count: number }[] = [];
  for (const r of rows) {
    const n = Number(r.n);
    selected += n;
    if (r.reason === null) eligible += n;
    else reasons.push({ reason: r.reason, count: n });
  }
  reasons.sort((a, b) => b.count - a.count);
  return { selected, eligible, excluded: selected - eligible, reasons };
}

export type LaunchCheck = { ok: boolean; problems: string[]; warnings: string[]; simulated: boolean };

export async function launchCheck(c: CampaignRow): Promise<LaunchCheck> {
  const problems: string[] = [];
  const warnings: string[] = [];
  const status = integrationStatus();
  const simulated = c.channel === "whatsapp" ? status.whatsapp.mock : status.email.mock;
  if (simulated) warnings.push(`SIMULATION MODE: ${c.channel === "whatsapp" ? "WhatsApp" : "email"} credentials are not configured, so no real messages will be sent. Results will be labelled “simulated”.`);
  if (!status.cron.configured) warnings.push("CRON_SECRET is not set, so the scheduled queue processor cannot run. Messages will stay pending until cron is configured.");
  if (c.channel === "email") {
    if (!c.subject?.trim()) problems.push("Add a subject line.");
    if (!c.body?.trim() && !c.html_body?.trim()) problems.push("Add the email content.");
    const unknown = unknownVariables(c.subject, c.body, c.html_body);
    if (unknown.length) problems.push(`Unknown personalization variables: ${unknown.map((u) => `{{${u}}}`).join(", ")}`);
    if (!env().EMAIL_POSTAL_ADDRESS) warnings.push("EMAIL_POSTAL_ADDRESS is not set. Many anti-spam laws require a postal address in marketing emails.");
  } else {
    const t = c.template_id ? await getTemplate(c.template_id) : null;
    if (!t || t.channel !== "whatsapp") problems.push("Choose a WhatsApp template. Marketing messages outside the 24-hour service window must use a Meta-approved template.");
    else {
      if (t.header_type === "IMAGE" && !t.header_media_id) problems.push(`Template “${t.name}” has an image header. Open the template and upload the image to send.`);
      if (t.meta_status !== "APPROVED") {
        if (simulated) warnings.push(`Template “${t.name}” is ${t.meta_status} at Meta. Allowed only because this is a simulation.`);
        else problems.push(`Template “${t.name}” is ${t.meta_status} at Meta. Only APPROVED templates can be sent. Open the template and use “Check approval status”, or wait for the automatic update.`);
      }
      if (t.meta_param_mapping.length !== positionalCount(t.body)) problems.push(`Template “${t.name}” has unmapped placeholders. Edit the template and choose a customer field for each {{n}}.`);
      if (t.status === "archived") problems.push("The selected template is archived.");
    }
  }
  return { ok: problems.length === 0, problems, warnings, simulated };
}

export async function launchCampaign(id: number, when: { mode: "now" } | { mode: "schedule"; at: Date }, userId: number) {
  const c = await getCampaign(id);
  if (!c) throw new ApiError(404, "Campaign not found.");
  if (c.status !== "draft") throw new ApiError(409, "This campaign has already been launched.");
  const check = await launchCheck(c);
  if (!check.ok) throw new ApiError(422, check.problems.join(" "));
  if (when.mode === "schedule" && when.at.getTime() < Date.now() + 60_000) throw new ApiError(422, "Schedule the campaign at least one minute in the future.");

  let snapshot: Record<string, unknown>;
  if (c.channel === "whatsapp") {
    const t = (await getTemplate(c.template_id!))!;
    snapshot = { templateId: t.id, templateName: t.meta_template_name, language: t.meta_language, body: t.body, mapping: t.meta_param_mapping, metaStatus: t.meta_status, headerImageUrl: await headerImageUrl(t) };
  } else {
    const s = await getSettings();
    snapshot = { subject: c.subject, body: c.body ?? "", html_body: c.html_body ?? "", fromName: s.default_sender_name, replyTo: s.default_reply_to };
  }
  const { where, params } = await audienceWhere(c);
  const dest = c.channel === "whatsapp" ? "c.whatsapp_number" : "c.email_normalized";

  return transaction(async (conn) => {
    const locked = await queryOne<{ status: string }>("SELECT status FROM campaigns WHERE id = ? FOR UPDATE", [id], conn);
    if (locked?.status !== "draft") throw new ApiError(409, "This campaign has already been launched.");
    await execute(
      `INSERT INTO campaign_recipients (campaign_id, customer_id, destination, status, skip_reason)
       SELECT ?, c.id, ${dest}, IF(x.reason IS NULL, 'pending', 'skipped'), x.reason
         FROM customers c JOIN (SELECT c.id AS cid, ${exclusionReasonSql(c.channel)} AS reason FROM customers c WHERE ${where}) x ON x.cid = c.id`,
      [id, ...params],
      conn,
    );
    const counts = await queryOne<{ total: number; eligible: number }>(
      "SELECT COUNT(*) AS total, SUM(status = 'pending') AS eligible FROM campaign_recipients WHERE campaign_id = ?",
      [id],
      conn,
    );
    const total = Number(counts?.total ?? 0);
    const eligible = Number(counts?.eligible ?? 0);
    if (eligible === 0) throw new ApiError(422, "No eligible recipients. Check consent and opt-out status of the selected customers.");
    const status = when.mode === "schedule" ? "scheduled" : "queued";
    await execute(
      `UPDATE campaigns SET status = ?, scheduled_at = ?, content_snapshot = ?, is_simulated = ?, launched_at = UTC_TIMESTAMP(), launched_by = ?,
              selected_count = ?, eligible_count = ?, excluded_count = ? WHERE id = ?`,
      [status, when.mode === "schedule" ? when.at : new Date(), JSON.stringify(snapshot), check.simulated ? 1 : 0, userId, total, eligible, total - eligible, id],
      conn,
    );
    return { status, total, eligible, excluded: total - eligible, simulated: check.simulated };
  });
}

export async function pauseCampaign(id: number) {
  const r = await execute("UPDATE campaigns SET status = 'paused' WHERE id = ? AND status IN ('scheduled','queued','running')", [id]);
  if (!r.affectedRows) throw new ApiError(409, "Only scheduled or sending campaigns can be paused.");
}

export async function resumeCampaign(id: number) {
  const r = await execute(
    "UPDATE campaigns SET status = IF(scheduled_at > UTC_TIMESTAMP(), 'scheduled', IF(started_at IS NULL, 'queued', 'running')) WHERE id = ? AND status = 'paused'",
    [id],
  );
  if (!r.affectedRows) throw new ApiError(409, "Only paused campaigns can be resumed.");
}

export async function cancelCampaign(id: number) {
  await transaction(async (conn) => {
    const r = await execute(
      "UPDATE campaigns SET status = 'cancelled', cancelled_at = UTC_TIMESTAMP() WHERE id = ? AND status IN ('draft','scheduled','queued','running','paused')",
      [id],
      conn,
    );
    if (!r.affectedRows) throw new ApiError(409, "This campaign can no longer be cancelled.");
    await execute("UPDATE campaign_recipients SET status = 'cancelled', locked_by = NULL WHERE campaign_id = ? AND status IN ('pending','retry')", [id], conn);
  });
}

export async function duplicateCampaign(id: number, userId: number): Promise<number> {
  const c = await getCampaign(id);
  if (!c) throw new ApiError(404, "Campaign not found.");
  const res = await execute(
    `INSERT INTO campaigns (name, description, channel, status, template_id, segment_id, customer_ids, subject, body, html_body, created_by)
     SELECT CONCAT(LEFT(name, 140), ' (copy)'), description, channel, 'draft', template_id, segment_id, customer_ids, subject, body, html_body, ? FROM campaigns WHERE id = ?`,
    [userId, id],
  );
  return res.insertId;
}

export async function deleteDraft(id: number) {
  const r = await execute("DELETE FROM campaigns WHERE id = ? AND status IN ('draft','cancelled')", [id]);
  if (!r.affectedRows) throw new ApiError(409, "Only draft or cancelled campaigns can be deleted.");
}

/** Renders the campaign for preview with sample or real customer data. */
export async function previewCampaign(c: CampaignRow, data: PersonalizationData = SAMPLE_DATA) {
  const s = await getSettings();
  if (c.channel === "email") {
    return { channel: "email" as const, ...renderEmail({ subject: c.subject ?? "", body: c.body ?? "", html_body: c.html_body }, data, { workspace: s.workspace_name, postalAddress: env().EMAIL_POSTAL_ADDRESS }) };
  }
  const t = c.template_id ? await getTemplate(c.template_id) : null;
  if (!t) return { channel: "whatsapp" as const, text: "", templateName: null, params: [] as string[] };
  return {
    channel: "whatsapp" as const,
    text: renderWhatsApp(t.body, t.meta_param_mapping, data),
    templateName: t.meta_template_name,
    language: t.meta_language,
    metaStatus: t.meta_status,
    params: whatsappParams(t.meta_param_mapping, data),
    headerImageUrl: await headerImageUrl(t),
  };
}

/** Sends one test message to the administrator. Never touches recipients. */
export async function sendTest(c: CampaignRow, to: string, userId: number) {
  const s = await getSettings();
  const data: PersonalizationData = { ...SAMPLE_DATA, unsubscribe_url: `${unsubscribeUrl(0).split("?")[0]}?test=1` };
  void userId;
  if (c.channel === "email") {
    const r = renderEmail({ subject: c.subject ?? "", body: c.body ?? "", html_body: c.html_body }, data, { workspace: s.workspace_name, postalAddress: env().EMAIL_POSTAL_ADDRESS });
    const result = await sendEmail({ to, subject: `[TEST] ${r.subject}`, html: r.html, text: r.text, fromName: s.default_sender_name, replyTo: s.default_reply_to, idempotencyKey: `test-${c.id}-${Date.now()}` });
    await recordTest("email", to, `[TEST] ${r.subject}`, r.text, result, c.id);
    return result;
  }
  const t = c.template_id ? await getTemplate(c.template_id) : null;
  if (!t || !t.meta_template_name || !t.meta_language) throw new ApiError(422, "Choose a WhatsApp template first.");
  const result = await sendTemplate({ to, templateName: t.meta_template_name, language: t.meta_language, bodyParams: whatsappParams(t.meta_param_mapping, data), headerImageUrl: await headerImageUrl(t) });
  await recordTest("whatsapp", to, null, renderWhatsApp(t.body, t.meta_param_mapping, data), result, c.id);
  return result;
}

async function recordTest(channel: Channel, to: string, subject: string | null, body: string, result: Awaited<ReturnType<typeof sendEmail>>, campaignId: number | null) {
  await execute(
    `INSERT INTO messages (channel, direction, provider, provider_message_id, campaign_id, to_address, subject, body, status, is_test, error_code, error_message, sent_at, failed_at)
     VALUES (?, 'outbound', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
    [
      channel,
      result.ok && result.simulated ? "simulated" : channel === "email" ? "resend" : "whatsapp",
      result.ok ? result.providerMessageId : null,
      campaignId,
      to,
      subject,
      body.slice(0, 60000),
      result.ok ? (result.simulated ? "simulated" : "sent") : "failed",
      result.ok ? null : result.code,
      result.ok ? null : result.message.slice(0, 1000),
      result.ok ? new Date() : null,
      result.ok ? null : new Date(),
    ],
  );
}

export { customerToData };
