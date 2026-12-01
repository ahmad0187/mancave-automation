import "server-only";
import crypto from "node:crypto";
import { env, integrationStatus } from "../env";
import { fetchWithTimeout, networkFailure, type SendResult } from "./types";

const API = "https://api.resend.com";

export function emailSimulated(): boolean {
  return integrationStatus().email.mock;
}

export type EmailSend = {
  to: string;
  subject: string;
  html: string;
  text: string;
  fromName?: string;
  replyTo?: string;
  unsubscribeUrl?: string;
  idempotencyKey: string;
  tags?: Record<string, string>;
};

function fromHeader(name?: string): string {
  const e = env();
  const display = (name || e.EMAIL_FROM_NAME || "").replace(/["<>]/g, "").trim();
  return display ? `${display} <${e.EMAIL_FROM}>` : e.EMAIL_FROM!;
}

export async function sendEmail(msg: EmailSend): Promise<SendResult> {
  if (emailSimulated()) {
    return { ok: true, providerMessageId: `sim_em_${crypto.randomUUID()}`, simulated: true };
  }
  const e = env();
  const headers: Record<string, string> = {};
  if (msg.unsubscribeUrl) {
    headers["List-Unsubscribe"] = `<${msg.unsubscribeUrl}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }
  const body = {
    from: fromHeader(msg.fromName),
    to: [msg.to],
    subject: msg.subject,
    html: msg.html,
    text: msg.text,
    ...(msg.replyTo || e.EMAIL_REPLY_TO ? { reply_to: msg.replyTo || e.EMAIL_REPLY_TO } : {}),
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(msg.tags ? { tags: Object.entries(msg.tags).map(([name, value]) => ({ name, value: value.replace(/[^A-Za-z0-9_-]/g, "_") })) } : {}),
  };
  try {
    const res = await fetchWithTimeout(`${API}/emails`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${e.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": msg.idempotencyKey.slice(0, 256),
      },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as { id?: string; name?: string; message?: string };
    if (res.ok && data.id) return { ok: true, providerMessageId: data.id, simulated: false };
    const code = data.name || `http_${res.status}`;
    const message = data.message || `Resend returned HTTP ${res.status}`;
    if (res.status === 429 || res.status >= 500) return { ok: false, kind: "transient", code, message };
    if (res.status === 401 || res.status === 403) return { ok: false, kind: "fatal", code, message };
    return { ok: false, kind: "permanent", code, message };
  } catch (err) {
    return networkFailure(err);
  }
}

export async function testResend(): Promise<{ ok: boolean; simulated: boolean; message: string; domains?: { name: string; status: string }[] }> {
  if (emailSimulated()) {
    const s = integrationStatus().email;
    return {
      ok: false,
      simulated: true,
      message: s.missing.length ? `Simulation mode — set ${s.missing.join(", ")} to send real email.` : "Simulation mode is forced by PROVIDER_MOCK_MODE=true.",
    };
  }
  try {
    const res = await fetchWithTimeout(`${API}/domains`, { headers: { Authorization: `Bearer ${env().RESEND_API_KEY}` } });
    const data = (await res.json().catch(() => ({}))) as { data?: { name: string; status: string }[]; message?: string; name?: string };
    if (res.status === 401 && data.name === "restricted_api_key") {
      return { ok: true, simulated: false, message: "API key accepted (sending-only key, so domain status cannot be listed). Send a test email to confirm." };
    }
    if (!res.ok) return { ok: false, simulated: false, message: `Resend rejected the key: ${data.message ?? res.status}` };
    const sender = env().EMAIL_FROM?.split("@")[1]?.toLowerCase();
    const domains = (data.data ?? []).map((d) => ({ name: d.name, status: d.status }));
    const match = domains.find((d) => d.name.toLowerCase() === sender);
    return {
      ok: !!match && match.status === "verified",
      simulated: false,
      domains,
      message: match
        ? `Sender domain ${match.name} is ${match.status}.`
        : `The sender domain "${sender}" is not in this Resend account. Add and verify it under Resend → Domains.`,
    };
  } catch (err) {
    return { ok: false, simulated: false, message: networkFailure(err).message };
  }
}

/** Verifies a Resend (Svix) webhook signature. */
export function verifyResendSignature(rawBody: string, h: Headers): boolean {
  const secret = env().RESEND_WEBHOOK_SECRET;
  const id = h.get("svix-id");
  const ts = h.get("svix-timestamp");
  const sigHeader = h.get("svix-signature");
  if (!secret || !id || !ts || !sigHeader) return false;
  const age = Math.abs(Date.now() / 1000 - Number(ts));
  if (!Number.isFinite(age) || age > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = crypto.createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest();
  return sigHeader.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const given = Buffer.from(sig, "base64");
    return given.length === expected.length && crypto.timingSafeEqual(given, expected);
  });
}
