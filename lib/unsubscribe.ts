import "server-only";
import crypto from "node:crypto";
import { config, requireEnv } from "./env";

/** Signed, non-expiring unsubscribe tokens: base64url(customerId.channel).sig */
function sign(payload: string): string {
  const { SESSION_SECRET } = requireEnv(["SESSION_SECRET"], "Unsubscribe links");
  return crypto.createHmac("sha256", `unsubscribe:${SESSION_SECRET}`).update(payload).digest("base64url").slice(0, 32);
}

export function unsubscribeToken(customerId: number, channel: "email" | "whatsapp" = "email"): string {
  const payload = Buffer.from(`${customerId}.${channel}`).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function verifyUnsubscribeToken(token: string): { customerId: number; channel: "email" | "whatsapp" } | null {
  const [payload, sig] = String(token || "").split(".");
  if (!payload || !sig) return null;
  const expected = sign(payload);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const [id, channel] = Buffer.from(payload, "base64url").toString("utf8").split(".");
  const customerId = Number(id);
  if (!Number.isInteger(customerId) || customerId <= 0 || (channel !== "email" && channel !== "whatsapp")) return null;
  return { customerId, channel };
}

export function unsubscribeUrl(customerId: number): string {
  return `${config.appUrl()}/unsubscribe?t=${encodeURIComponent(unsubscribeToken(customerId, "email"))}`;
}
