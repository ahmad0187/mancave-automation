import "server-only";
import { z } from "zod";
import { execute, query, queryOne, parseJson } from "./db";
import { detectVariables, unknownVariables, VARIABLES, SAMPLE_DATA, render, escapeHtml, textToHtml, htmlToText, type PersonalizationData } from "./personalize";
import { ApiError } from "./api";
import { fetchTemplates, submitTemplate, editTemplate, getTemplateStatus, uploadSampleImage, whatsappSimulated } from "./providers/whatsapp";
import { getMedia, getMediaData, mediaUrl } from "./media";
import { integrationStatus } from "./env";

export const META_STATUSES = ["NOT_SUBMITTED", "PENDING", "APPROVED", "REJECTED", "PAUSED", "DISABLED", "IN_APPEAL", "PENDING_DELETION", "DELETED", "LIMIT_EXCEEDED"] as const;

const variableName = z.enum(VARIABLES);

export const templateInputSchema = z
  .object({
    name: z.string().trim().min(1, "Name is required.").max(150),
    description: z.string().trim().max(500).default(""),
    channel: z.enum(["whatsapp", "email"]),
    status: z.enum(["draft", "active", "archived"]).default("active"),
    subject: z.string().trim().max(255).default(""),
    body: z.string().max(20000).default(""),
    html_body: z.string().max(500_000).default(""),
    meta_template_name: z.string().trim().max(512).default(""),
    meta_language: z.string().trim().max(15).default("en_US"),
    meta_category: z.enum(["MARKETING", "UTILITY", "AUTHENTICATION"]).default("MARKETING"),
    meta_param_mapping: z.array(variableName).max(20).default([]),
    header_type: z.enum(["NONE", "IMAGE"]).default("NONE"),
    header_media_id: z.number().int().positive().nullable().default(null),
  })
  .superRefine((t, ctx) => {
    if (t.channel === "email") {
      if (!t.subject) ctx.addIssue({ code: "custom", path: ["subject"], message: "Email templates need a subject." });
      if (!t.body.trim() && !t.html_body.trim()) ctx.addIssue({ code: "custom", path: ["body"], message: "Add a plain-text or HTML body." });
      const unknown = unknownVariables(t.subject, t.body, t.html_body);
      if (unknown.length) ctx.addIssue({ code: "custom", path: ["body"], message: `Unknown variables: ${unknown.map((u) => `{{${u}}}`).join(", ")}` });
    } else {
      if (t.header_type === "IMAGE" && !t.header_media_id) ctx.addIssue({ code: "custom", path: ["header_media_id"], message: "Upload the image to show above the message." });
      if (!t.body.trim()) ctx.addIssue({ code: "custom", path: ["body"], message: "Write the message text." });
      else {
        // Meta review rules — checked here so templates aren't rejected for formatting.
        if (t.body.length > 1024) ctx.addIssue({ code: "custom", path: ["body"], message: "WhatsApp template text can be at most 1024 characters." });
        if (/^\s*\{\{\s*\d+\s*\}\}/.test(t.body) || /\{\{\s*\d+\s*\}\}[\s.!?]*$/.test(t.body)) {
          ctx.addIssue({ code: "custom", path: ["body"], message: "Meta doesn't allow the text to start or end with a placeholder like {{1}}. Add words before/after it." });
        }
        const used = new Set([...t.body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])));
        const n = used.size ? Math.max(...used) : 0;
        for (let i = 1; i <= n; i++) {
          if (!used.has(i)) { ctx.addIssue({ code: "custom", path: ["body"], message: `Placeholders must be numbered in order: {{${i}}} is missing.` }); break; }
        }
        if (/\{\{[^}]*[^\d\s}][^}]*\}\}/.test(t.body)) ctx.addIssue({ code: "custom", path: ["body"], message: "WhatsApp templates use numbered placeholders only: {{1}}, {{2}}…" });
      }
      if (!/^[a-z0-9_]+$/.test(t.meta_template_name)) {
        ctx.addIssue({ code: "custom", path: ["meta_template_name"], message: "Use lowercase letters, numbers and underscores only, e.g. weekend_offer." });
      }
      if (!/^[a-z]{2,3}(_[A-Z]{2})?$/.test(t.meta_language)) ctx.addIssue({ code: "custom", path: ["meta_language"], message: "Use a Meta language code such as en_US, en, or ur." });
      const n = positionalCount(t.body);
      if (n !== t.meta_param_mapping.length) {
        ctx.addIssue({ code: "custom", path: ["meta_param_mapping"], message: `The body has ${n} placeholder(s) ({{1}}…); choose a customer field for each.` });
      }
    }
  });

export type TemplateInput = z.infer<typeof templateInputSchema>;

/** Highest {{n}} in a Meta template body. */
export function positionalCount(body: string): number {
  let max = 0;
  for (const m of body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]));
  return max;
}

export type TemplateRow = {
  id: number;
  name: string;
  description: string | null;
  channel: "whatsapp" | "email";
  status: string;
  subject: string | null;
  body: string;
  html_body: string | null;
  variables: string[];
  meta_template_name: string | null;
  meta_template_id: string | null;
  meta_language: string | null;
  meta_category: string | null;
  meta_status: string;
  meta_param_mapping: string[];
  header_type: "NONE" | "IMAGE";
  header_media_id: number | null;
  meta_last_synced_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

function hydrate(r: Record<string, unknown>): TemplateRow {
  return {
    ...(r as unknown as TemplateRow),
    variables: parseJson<string[]>(r.variables, []),
    meta_param_mapping: parseJson<string[]>(r.meta_param_mapping, []),
  };
}

export async function listTemplates(channel?: string): Promise<TemplateRow[]> {
  const rows = await query<Record<string, unknown>>(
    `SELECT * FROM message_templates ${channel ? "WHERE channel = ?" : ""} ORDER BY status = 'archived', updated_at DESC`,
    channel ? [channel] : [],
  );
  return rows.map(hydrate);
}

export async function getTemplate(id: number): Promise<TemplateRow | null> {
  const r = await queryOne<Record<string, unknown>>("SELECT * FROM message_templates WHERE id = ?", [id]);
  return r ? hydrate(r) : null;
}

function columns(t: TemplateInput) {
  const wa = t.channel === "whatsapp";
  return [
    t.name,
    t.description || null,
    t.channel,
    t.status,
    wa ? null : t.subject,
    t.body,
    wa ? null : t.html_body || null,
    JSON.stringify(wa ? t.meta_param_mapping : detectVariables(t.subject, t.body, t.html_body)),
    wa ? t.meta_template_name : null,
    wa ? t.meta_language : null,
    wa ? t.meta_category : null,
    wa ? JSON.stringify(t.meta_param_mapping) : null,
    wa ? t.header_type : "NONE",
    wa && t.header_type === "IMAGE" ? t.header_media_id : null,
  ];
}

/** Public URL of a template's header image, or undefined when it has none. */
export async function headerImageUrl(t: Pick<TemplateRow, "header_type" | "header_media_id">): Promise<string | undefined> {
  if (t.header_type !== "IMAGE" || !t.header_media_id) return undefined;
  const m = await getMedia(t.header_media_id);
  return m ? mediaUrl(m) : undefined;
}

export async function createTemplate(t: TemplateInput, userId: number): Promise<number> {
  try {
    const res = await execute(
      `INSERT INTO message_templates (name, description, channel, status, subject, body, html_body, variables, meta_template_name, meta_language, meta_category, meta_param_mapping, header_type, header_media_id, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...columns(t), userId],
    );
    return res.insertId;
  } catch (err) {
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") throw new ApiError(409, "A template with this Meta name and language already exists.");
    throw err;
  }
}

export async function updateTemplate(id: number, t: TemplateInput): Promise<void> {
  const existing = await getTemplate(id);
  if (!existing) throw new ApiError(404, "Template not found.");
  if (existing.channel !== t.channel) throw new ApiError(400, "A template's channel cannot be changed.");
  const wa = t.channel === "whatsapp";
  const identityChanged = wa && (existing.meta_template_name !== t.meta_template_name || existing.meta_language !== t.meta_language);
  // Swapping the image itself needs no new approval — only adding/removing the image header does.
  const textChanged = wa && !identityChanged && (existing.body !== t.body || existing.meta_category !== t.meta_category || existing.header_type !== t.header_type);
  // A new name/language is a different Meta template; edited text keeps the Meta id so it can be re-submitted as an edit.
  const reset = identityChanged
    ? ", meta_status = 'NOT_SUBMITTED', meta_template_id = NULL, meta_last_synced_at = NULL"
    : textChanged
      ? ", meta_status = 'NOT_SUBMITTED', meta_last_synced_at = NULL"
      : "";
  await execute(
    `UPDATE message_templates SET name = ?, description = ?, channel = ?, status = ?, subject = ?, body = ?, html_body = ?, variables = ?,
            meta_template_name = ?, meta_language = ?, meta_category = ?, meta_param_mapping = ?, header_type = ?, header_media_id = ?
            ${reset}
      WHERE id = ?`,
    [...columns(t), id],
  );
}

/**
 * Pulls templates and approval statuses from Meta. Local approval status is
 * only ever set from Meta's response — never assumed.
 */
export async function syncWhatsAppTemplates(userId: number): Promise<{ updated: number; created: number; total: number }> {
  const remote = await fetchTemplates();
  let updated = 0;
  let created = 0;
  // Mark templates that no longer exist at Meta.
  const localWa = await query<{ id: number; meta_template_name: string; meta_language: string }>(
    "SELECT id, meta_template_name, meta_language FROM message_templates WHERE channel = 'whatsapp' AND meta_template_name IS NOT NULL",
  );
  for (const t of remote) {
    const body = t.components?.find((c) => c.type === "BODY")?.text ?? "";
    const headerType = t.components?.some((c) => c.type === "HEADER" && c.format === "IMAGE") ? "IMAGE" : "NONE";
    const category = ["MARKETING", "UTILITY", "AUTHENTICATION"].includes(t.category) ? t.category : null;
    const local = localWa.find((l) => l.meta_template_name === t.name && l.meta_language === t.language);
    if (local) {
      await execute(
        "UPDATE message_templates SET meta_status = ?, meta_template_id = ?, meta_category = ?, body = ?, header_type = ?, meta_last_synced_at = UTC_TIMESTAMP() WHERE id = ?",
        [t.status, t.id, category, body, headerType, local.id],
      );
      updated++;
    } else {
      const n = positionalCount(body);
      await execute(
        `INSERT INTO message_templates (name, description, channel, status, body, header_type, variables, meta_template_name, meta_template_id, meta_language, meta_category, meta_status, meta_param_mapping, meta_last_synced_at, created_by)
         VALUES (?, ?, 'whatsapp', ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?)`,
        [
          t.name.replace(/_/g, " "),
          "Imported from Meta",
          n === 0 && headerType === "NONE" ? "active" : "draft",
          body,
          headerType,
          t.name,
          t.id,
          t.language,
          category,
          t.status,
          n === 0 ? "[]" : null,
          userId,
        ],
      );
      created++;
    }
  }
  for (const l of localWa) {
    if (!remote.some((t) => t.name === l.meta_template_name && t.language === l.meta_language)) {
      await execute("UPDATE message_templates SET meta_status = 'NOT_SUBMITTED', meta_last_synced_at = UTC_TIMESTAMP() WHERE id = ? AND meta_status <> 'NOT_SUBMITTED'", [l.id]);
    }
  }
  return { updated, created, total: remote.length };
}

function assertWhatsAppLive() {
  const s = integrationStatus().whatsapp;
  if (!s.configured) throw new ApiError(503, `Connect WhatsApp first: set ${s.missing.join(", ")}.`);
  if (whatsappSimulated()) throw new ApiError(503, "Simulation mode is on (PROVIDER_MOCK_MODE=true). Set it to false and restart the app to submit templates to Meta.");
}

/**
 * Sends a WhatsApp template to Meta for review straight from the app. The
 * approval status is then taken only from Meta (cron, webhook or "Check status").
 */
export async function submitTemplateToMeta(id: number): Promise<{ status: string; message: string }> {
  assertWhatsAppLive();
  const t = await getTemplate(id);
  if (!t || t.channel !== "whatsapp") throw new ApiError(404, "WhatsApp template not found.");
  if (!t.meta_template_name || !t.meta_language || !t.meta_category) throw new ApiError(400, "Save the template with a Meta name, language and category first.");
  if (t.meta_status === "APPROVED" || t.meta_status === "PENDING" || t.meta_status === "IN_APPEAL") {
    throw new ApiError(409, `This template is already ${t.meta_status.replace(/_/g, " ").toLowerCase()} at Meta.`);
  }
  if (t.meta_param_mapping.length !== positionalCount(t.body)) throw new ApiError(400, "Choose a customer field for every {{n}} placeholder first.");
  const submission = {
    name: t.meta_template_name,
    language: t.meta_language,
    category: t.meta_category as "MARKETING" | "UTILITY" | "AUTHENTICATION",
    body: t.body,
    examples: t.meta_param_mapping.map((v) => String(SAMPLE_DATA[v as keyof PersonalizationData] ?? "Ahmed")),
    headerHandle: undefined as string | undefined,
  };
  try {
    if (t.header_type === "IMAGE") {
      const img = t.header_media_id ? await getMediaData(t.header_media_id) : null;
      if (!img) throw new ApiError(400, "Upload the header image first.");
      submission.headerHandle = await uploadSampleImage(img.data, img.mime_type, img.file_name);
    }
    if (t.meta_template_id) {
      await editTemplate(t.meta_template_id, submission);
      await execute("UPDATE message_templates SET meta_status = 'PENDING', meta_last_synced_at = UTC_TIMESTAMP() WHERE id = ?", [id]);
      return { status: "PENDING", message: "Edited template re-submitted to Meta for review." };
    }
    const r = await submitTemplate(submission);
    const status = (r.status || "PENDING").toUpperCase();
    const category = ["MARKETING", "UTILITY", "AUTHENTICATION"].includes(r.category ?? "") ? r.category : t.meta_category;
    await execute(
      "UPDATE message_templates SET meta_template_id = ?, meta_status = ?, meta_category = ?, meta_last_synced_at = UTC_TIMESTAMP() WHERE id = ?",
      [r.id, status, category ?? t.meta_category, id],
    );
    const recat = category !== t.meta_category ? ` Meta moved it to the ${String(category).toLowerCase()} category.` : "";
    return {
      status,
      message: status === "APPROVED" ? `Approved by Meta — ready to use.${recat}` : `Submitted to Meta (status: ${status}). Approval usually takes minutes; the status updates automatically.${recat}`,
    };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(502, (err as Error).message);
  }
}

/** Fetches the latest review status of one submitted template from Meta. */
export async function refreshTemplateStatus(id: number): Promise<{ status: string; reason?: string }> {
  assertWhatsAppLive();
  const t = await getTemplate(id);
  if (!t?.meta_template_id) throw new ApiError(400, "This template hasn't been submitted to Meta yet.");
  try {
    const r = await getTemplateStatus(t.meta_template_id);
    await execute("UPDATE message_templates SET meta_status = ?, meta_last_synced_at = UTC_TIMESTAMP() WHERE id = ?", [r.status, id]);
    const reason = r.rejected_reason && r.rejected_reason !== "NONE" ? r.rejected_reason : undefined;
    return { status: r.status, reason };
  } catch (err) {
    throw new ApiError(502, (err as Error).message);
  }
}

/** Called from the cron run: refreshes a few templates still waiting for Meta's review. Never throws. */
export async function refreshPendingTemplates(limit = 5): Promise<number> {
  const s = integrationStatus().whatsapp;
  if (!s.configured || whatsappSimulated()) return 0;
  const rows = await query<{ id: number; meta_template_id: string }>(
    `SELECT id, meta_template_id FROM message_templates
      WHERE channel = 'whatsapp' AND meta_template_id IS NOT NULL AND meta_status IN ('PENDING', 'IN_APPEAL')
        AND (meta_last_synced_at IS NULL OR meta_last_synced_at < UTC_TIMESTAMP() - INTERVAL 2 MINUTE)
      ORDER BY meta_last_synced_at LIMIT ?`,
    [limit],
  );
  let n = 0;
  for (const r of rows) {
    try {
      const st = await getTemplateStatus(r.meta_template_id);
      await execute("UPDATE message_templates SET meta_status = ?, meta_last_synced_at = UTC_TIMESTAMP() WHERE id = ?", [st.status, r.id]);
      n++;
    } catch {
      await execute("UPDATE message_templates SET meta_last_synced_at = UTC_TIMESTAMP() WHERE id = ?", [r.id]);
    }
  }
  return n;
}

/** Applies a "message_template_status_update" webhook from Meta. */
export async function applyTemplateStatusWebhook(v: { event?: string; message_template_id?: string | number; message_template_name?: string; message_template_language?: string }): Promise<boolean> {
  if (!v.event) return false;
  const status = v.event.toUpperCase();
  const r = v.message_template_id
    ? await execute("UPDATE message_templates SET meta_status = ?, meta_last_synced_at = UTC_TIMESTAMP() WHERE channel = 'whatsapp' AND meta_template_id = ?", [status, String(v.message_template_id)])
    : null;
  if (r && r.affectedRows > 0) return true;
  if (v.message_template_name && v.message_template_language) {
    const r2 = await execute(
      "UPDATE message_templates SET meta_status = ?, meta_template_id = COALESCE(meta_template_id, ?), meta_last_synced_at = UTC_TIMESTAMP() WHERE channel = 'whatsapp' AND meta_template_name = ? AND meta_language = ?",
      [status, v.message_template_id ? String(v.message_template_id) : null, v.message_template_name, v.message_template_language],
    );
    return r2.affectedRows > 0;
  }
  return false;
}

export function whatsappParams(mapping: string[], data: PersonalizationData): string[] {
  // Meta rejects empty parameters; customers without a name are greeted as "there" ("Hi there, …").
  const NAME_FIELDS = new Set(["first_name", "last_name", "full_name"]);
  return mapping.map((v) => (data[v as keyof PersonalizationData] ?? "").toString().trim() || (NAME_FIELDS.has(v) ? "there" : "-"));
}

/** Renders a Meta template body with {{n}} replaced by the mapped customer fields. */
export function renderWhatsApp(body: string, mapping: string[], data: PersonalizationData): string {
  const params = whatsappParams(mapping, data);
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => params[Number(n) - 1] ?? `{{${n}}}`);
}

export type RenderedEmail = { subject: string; html: string; text: string };

/** Full marketing email: personalized, with a compliant unsubscribe footer. */
export function renderEmail(
  content: { subject: string; body: string; html_body: string | null },
  data: PersonalizationData,
  footer: { workspace: string; postalAddress?: string },
): RenderedEmail {
  const unsub = data.unsubscribe_url ?? "";
  const subject = render(content.subject, data).replace(/[\r\n]+/g, " ").slice(0, 255);
  const htmlSource = content.html_body?.trim() ? content.html_body : textToHtml(content.body);
  let html = render(htmlSource, data, { html: true });
  const hasUnsubHtml = /\{\{\s*unsubscribe_url\s*\}\}/i.test(htmlSource);
  const footerHtml = `<div style="margin-top:32px;padding-top:16px;border-top:1px solid #e5e7eb;font:12px/1.5 Arial,sans-serif;color:#6b7280">
You are receiving this email because you agreed to hear from ${escapeHtml(footer.workspace)}.
${footer.postalAddress ? `<br>${escapeHtml(footer.postalAddress)}` : ""}
${hasUnsubHtml ? "" : `<br><a href="${unsub}" style="color:#6b7280;text-decoration:underline">Unsubscribe</a>`}</div>`;
  html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${footerHtml}</body>`) : `${html}${footerHtml}`;
  if (!/<html/i.test(html)) {
    html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:24px;background:#ffffff;font:15px/1.6 Arial,sans-serif;color:#111827"><div style="max-width:600px;margin:0 auto">${html}</div></body></html>`;
  }
  const textSource = content.body?.trim() ? content.body : "";
  let text = textSource ? render(textSource, data) : "";
  if (!text) text = htmlToText(render(htmlSource, data));
  if (!/\{\{\s*unsubscribe_url\s*\}\}/i.test(textSource)) text += `\n\n—\nUnsubscribe: ${unsub}`;
  if (footer.postalAddress) text += `\n${footer.postalAddress}`;
  return { subject, html, text };
}
