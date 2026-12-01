import "server-only";
import { z } from "zod";
import { execute, query, queryOne, parseJson } from "./db";
import { detectVariables, unknownVariables, VARIABLES, render, escapeHtml, textToHtml, htmlToText, type PersonalizationData } from "./personalize";
import { ApiError } from "./api";
import { fetchTemplates } from "./providers/whatsapp";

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
  })
  .superRefine((t, ctx) => {
    if (t.channel === "email") {
      if (!t.subject) ctx.addIssue({ code: "custom", path: ["subject"], message: "Email templates need a subject." });
      if (!t.body.trim() && !t.html_body.trim()) ctx.addIssue({ code: "custom", path: ["body"], message: "Add a plain-text or HTML body." });
      const unknown = unknownVariables(t.subject, t.body, t.html_body);
      if (unknown.length) ctx.addIssue({ code: "custom", path: ["body"], message: `Unknown variables: ${unknown.map((u) => `{{${u}}}`).join(", ")}` });
    } else {
      if (!t.body.trim()) ctx.addIssue({ code: "custom", path: ["body"], message: "Paste the template body exactly as approved in Meta." });
      if (!/^[a-z0-9_]+$/.test(t.meta_template_name)) {
        ctx.addIssue({ code: "custom", path: ["meta_template_name"], message: "Use the exact Meta template name (lowercase letters, numbers, underscores)." });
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
  ];
}

export async function createTemplate(t: TemplateInput, userId: number): Promise<number> {
  try {
    const res = await execute(
      `INSERT INTO message_templates (name, description, channel, status, subject, body, html_body, variables, meta_template_name, meta_language, meta_category, meta_param_mapping, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
  const metaChanged =
    t.channel === "whatsapp" &&
    (existing.meta_template_name !== t.meta_template_name || existing.meta_language !== t.meta_language || existing.body !== t.body);
  await execute(
    `UPDATE message_templates SET name = ?, description = ?, channel = ?, status = ?, subject = ?, body = ?, html_body = ?, variables = ?,
            meta_template_name = ?, meta_language = ?, meta_category = ?, meta_param_mapping = ?
            ${metaChanged ? ", meta_status = 'NOT_SUBMITTED', meta_template_id = NULL, meta_last_synced_at = NULL" : ""}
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
    const category = ["MARKETING", "UTILITY", "AUTHENTICATION"].includes(t.category) ? t.category : null;
    const local = localWa.find((l) => l.meta_template_name === t.name && l.meta_language === t.language);
    if (local) {
      await execute(
        "UPDATE message_templates SET meta_status = ?, meta_template_id = ?, meta_category = ?, body = ?, meta_last_synced_at = UTC_TIMESTAMP() WHERE id = ?",
        [t.status, t.id, category, body, local.id],
      );
      updated++;
    } else {
      const n = positionalCount(body);
      await execute(
        `INSERT INTO message_templates (name, description, channel, status, body, variables, meta_template_name, meta_template_id, meta_language, meta_category, meta_status, meta_param_mapping, meta_last_synced_at, created_by)
         VALUES (?, ?, 'whatsapp', ?, ?, '[]', ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP(), ?)`,
        [
          t.name.replace(/_/g, " "),
          "Imported from Meta",
          n === 0 ? "active" : "draft",
          body,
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

export function whatsappParams(mapping: string[], data: PersonalizationData): string[] {
  return mapping.map((v) => (data[v as keyof PersonalizationData] ?? "").toString().trim() || "-");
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
