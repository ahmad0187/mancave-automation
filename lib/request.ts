import "server-only";
import { headers } from "next/headers";

export type RequestMeta = { ip: string; userAgent: string };

export function metaFromHeaders(h: Headers): RequestMeta {
  const fwd = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ip = fwd || h.get("x-real-ip") || h.get("cf-connecting-ip") || "unknown";
  return { ip: ip.slice(0, 64), userAgent: (h.get("user-agent") || "").slice(0, 255) };
}

export async function requestMeta(): Promise<RequestMeta> {
  return metaFromHeaders(await headers());
}
