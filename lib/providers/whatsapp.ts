import "server-only";
import crypto from "node:crypto";
import { config, env, integrationStatus } from "../env";
import { fetchWithTimeout, networkFailure, type SendResult } from "./types";

const GRAPH = "https://graph.facebook.com";

export function whatsappSimulated(): boolean {
  return integrationStatus().whatsapp.mock;
}

// hPanel values sometimes carry stray spaces or quotes, which Meta rejects as "Invalid parameter".
const clean = (v: string | undefined) => (v ?? "").trim().replace(/^["']|["']$/g, "").trim();

function creds() {
  const e = env();
  return {
    phoneNumberId: clean(e.WHATSAPP_PHONE_NUMBER_ID),
    wabaId: clean(e.WHATSAPP_BUSINESS_ACCOUNT_ID),
    token: clean(e.WHATSAPP_ACCESS_TOKEN),
    base: `${GRAPH}/${config.graphVersion()}`,
  };
}

// https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
const TRANSIENT_CODES = new Set([1, 2, 4, 17, 341, 80007, 130429, 131000, 131016, 131048, 131056, 133004]);
const FATAL_CODES = new Set([0, 3, 10, 190, 200, 368, 131031, 131042, 131045, 131052, 133010]);

type GraphError = {
  error?: { message?: string; code?: number; error_subcode?: number; error_user_title?: string; error_user_msg?: string; error_data?: { details?: string } };
};

function classify(status: number, body: GraphError): { kind: "transient" | "permanent" | "fatal"; code: string; message: string } {
  const code = body.error?.code;
  const e = body.error;
  const parts = [e?.message, e?.error_user_msg, e?.error_data?.details].filter(Boolean);
  const codes = [e?.code !== undefined ? `code ${e.code}` : "", e?.error_subcode ? `subcode ${e.error_subcode}` : ""].filter(Boolean).join(", ");
  const message = (parts.join(" — ") || `HTTP ${status}`) + (codes ? ` (${codes})` : "");
  const c = code !== undefined ? String(code) : `http_${status}`;
  if (code !== undefined && FATAL_CODES.has(code)) return { kind: "fatal", code: c, message };
  if (status === 429 || status >= 500 || (code !== undefined && TRANSIENT_CODES.has(code))) return { kind: "transient", code: c, message };
  if (status === 401 || status === 403) return { kind: "fatal", code: c, message };
  return { kind: "permanent", code: c, message };
}

export type TemplateSend = {
  to: string; // E.164
  templateName: string;
  language: string;
  bodyParams: string[];
  /** Public https URL of the header image, for templates with an IMAGE header. */
  headerImageUrl?: string;
};

export async function sendTemplate(msg: TemplateSend): Promise<SendResult> {
  if (whatsappSimulated()) {
    return { ok: true, providerMessageId: `sim_wa_${crypto.randomUUID()}`, simulated: true };
  }
  const c = creds();
  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to: msg.to.replace(/^\+/, ""),
    type: "template",
    template: {
      name: msg.templateName,
      language: { code: msg.language },
      ...(() => {
        const components: unknown[] = [];
        if (msg.headerImageUrl) components.push({ type: "header", parameters: [{ type: "image", image: { link: msg.headerImageUrl } }] });
        if (msg.bodyParams.length) components.push({ type: "body", parameters: msg.bodyParams.map((text) => ({ type: "text", text: text || "-" })) });
        return components.length ? { components } : {};
      })(),
    },
  };
  try {
    const res = await fetchWithTimeout(`${c.base}/${c.phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${c.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = (await res.json().catch(() => ({}))) as GraphError & { messages?: { id: string }[] };
    if (res.ok && body.messages?.[0]?.id) return { ok: true, providerMessageId: body.messages[0].id, simulated: false };
    return { ok: false, ...classify(res.status, body) };
  } catch (err) {
    return networkFailure(err);
  }
}

export async function testConnection(): Promise<{ ok: boolean; simulated: boolean; message: string; details?: Record<string, unknown> }> {
  if (whatsappSimulated()) {
    const s = integrationStatus().whatsapp;
    return {
      ok: false,
      simulated: true,
      message: s.missing.length ? `Simulation mode — set ${s.missing.join(", ")} to connect to Meta.` : "Simulation mode is forced by PROVIDER_MOCK_MODE=true.",
    };
  }
  const c = creds();
  try {
    const res = await fetchWithTimeout(
      `${c.base}/${c.phoneNumberId}?fields=display_phone_number,verified_name,quality_rating,code_verification_status,throughput`,
      { headers: { Authorization: `Bearer ${c.token}` } },
    );
    const body = (await res.json().catch(() => ({}))) as GraphError & Record<string, unknown>;
    if (!res.ok) return { ok: false, simulated: false, message: `Meta rejected the request: ${classify(res.status, body).message}` };
    return {
      ok: true,
      simulated: false,
      message: `Connected to ${body.verified_name ?? "WhatsApp number"} (${body.display_phone_number ?? "unknown"})`,
      details: {
        displayPhoneNumber: body.display_phone_number,
        verifiedName: body.verified_name,
        qualityRating: body.quality_rating,
        verificationStatus: body.code_verification_status,
      },
    };
  } catch (err) {
    return { ok: false, simulated: false, message: networkFailure(err).message };
  }
}

export type MetaTemplate = {
  id: string;
  name: string;
  language: string;
  status: string;
  category: string;
  components: { type: string; text?: string; format?: string }[];
};

export async function fetchTemplates(): Promise<MetaTemplate[]> {
  const c = creds();
  const out: MetaTemplate[] = [];
  let url: string | undefined = `${c.base}/${c.wabaId}/message_templates?fields=id,name,language,status,category,components&limit=100`;
  for (let page = 0; url && page < 20; page++) {
    const res = await fetchWithTimeout(url, { headers: { Authorization: `Bearer ${c.token}` } });
    const body = (await res.json().catch(() => ({}))) as GraphError & { data?: MetaTemplate[]; paging?: { next?: string } };
    if (!res.ok) {
      const hint = page === 0 && body.error?.code === 100
        ? ` Check WHATSAPP_BUSINESS_ACCOUNT_ID (now "${c.wabaId}"). Under Meta's new account model it must be the Messaging account ID (Business settings → Accounts → Messaging accounts), not the WhatsApp account, Business portfolio, app or phone number ID.`
        : "";
      throw new Error(`Meta rejected the template request: ${classify(res.status, body).message}.${hint}`);
    }
    out.push(...(body.data ?? []));
    url = body.paging?.next;
  }
  return out;
}

export type TemplateSubmission = {
  name: string;
  language: string;
  category: "MARKETING" | "UTILITY" | "AUTHENTICATION";
  body: string;
  /** One sample value per {{n}} placeholder — Meta requires these for review. */
  examples: string[];
  /** Upload handle of a sample image, for templates with an IMAGE header. */
  headerHandle?: string;
};

function components(t: Pick<TemplateSubmission, "body" | "examples" | "headerHandle">) {
  const body = { type: "BODY", text: t.body, ...(t.examples.length ? { example: { body_text: [t.examples] } } : {}) };
  return t.headerHandle ? [{ type: "HEADER", format: "IMAGE", example: { header_handle: [t.headerHandle] } }, body] : [body];
}

/**
 * Uploads a sample image with Meta's Resumable Upload API and returns the handle
 * Meta needs to review an IMAGE-header template.
 */
export async function uploadSampleImage(data: Buffer, mimeType: string, fileName: string): Promise<string> {
  const c = creds();
  let appId = (env().META_APP_ID ?? "").trim();
  if (!appId) {
    const r = await fetchWithTimeout(`${c.base}/app?fields=id`, { headers: { Authorization: `Bearer ${c.token}` } });
    const b = (await r.json().catch(() => ({}))) as GraphError & { id?: string };
    if (!r.ok || !b.id) throw new Error(`Couldn't find the Meta app for this access token (${classify(r.status, b).message}). Set META_APP_ID in the environment variables.`);
    appId = b.id;
  }
  const qs = new URLSearchParams({ file_name: fileName, file_length: String(data.length), file_type: mimeType });
  const s1 = await fetchWithTimeout(`${c.base}/${appId}/uploads?${qs}`, { method: "POST", headers: { Authorization: `Bearer ${c.token}` } });
  const b1 = (await s1.json().catch(() => ({}))) as GraphError & { id?: string };
  if (!s1.ok || !b1.id) throw new Error(`Meta rejected the image upload: ${classify(s1.status, b1).message}`);
  const s2 = await fetchWithTimeout(`${c.base}/${b1.id}`, {
    method: "POST",
    headers: { Authorization: `OAuth ${c.token}`, file_offset: "0", "Content-Type": mimeType },
    body: new Uint8Array(data),
  });
  const b2 = (await s2.json().catch(() => ({}))) as GraphError & { h?: string };
  if (!s2.ok || !b2.h) throw new Error(`Meta rejected the image upload: ${classify(s2.status, b2).message}`);
  return b2.h;
}

async function graphPost<T>(url: string, token: string, payload: unknown, what: string): Promise<T> {
  const res = await fetchWithTimeout(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = (await res.json().catch(() => ({}))) as GraphError & T;
  if (!res.ok) {
    const sub = body.error?.error_subcode;
    const hint = sub === 2388023 || sub === 2388024
      ? " A template with this name already exists at Meta (or was deleted recently). Use a different Meta template name."
      : sub === 2388339
        ? " WHATSAPP_BUSINESS_ACCOUNT_ID must be the Messaging account ID (Business settings → Accounts → Messaging accounts), not the WhatsApp account ID."
        : "";
    throw new Error(`Meta rejected the ${what}: ${classify(res.status, body).message}.${hint}`);
  }
  return body;
}

/** Submits a new template to Meta for review. */
export async function submitTemplate(t: TemplateSubmission): Promise<{ id: string; status: string; category?: string }> {
  const c = creds();
  return graphPost(`${c.base}/${c.wabaId}/message_templates`, c.token, {
    name: t.name,
    language: t.language,
    category: t.category,
    components: components(t),
  }, "template submission");
}

/** Re-submits an existing Meta template with edited text (Meta limits how often this is allowed). */
export async function editTemplate(templateId: string, t: TemplateSubmission): Promise<{ success?: boolean }> {
  const c = creds();
  return graphPost(`${c.base}/${encodeURIComponent(templateId)}`, c.token, { category: t.category, components: components(t) }, "template edit");
}

/** Current review status of one template at Meta. */
export async function getTemplateStatus(templateId: string): Promise<{ status: string; category?: string; rejected_reason?: string }> {
  const c = creds();
  const res = await fetchWithTimeout(`${c.base}/${encodeURIComponent(templateId)}?fields=status,category,rejected_reason`, {
    headers: { Authorization: `Bearer ${c.token}` },
  });
  const body = (await res.json().catch(() => ({}))) as GraphError & { status?: string; category?: string; rejected_reason?: string };
  if (!res.ok || !body.status) throw new Error(`Meta rejected the status request: ${classify(res.status, body).message}`);
  return { status: body.status, category: body.category, rejected_reason: body.rejected_reason };
}

/** Verifies X-Hub-Signature-256 against the raw request body. */
export function verifyMetaSignature(rawBody: string, header: string | null): boolean {
  const secret = env().META_APP_SECRET;
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const given = header.slice(7);
  if (given.length !== expected.length) return false;
  return crypto.timingSafeEqual(Buffer.from(given, "hex"), Buffer.from(expected, "hex"));
}
