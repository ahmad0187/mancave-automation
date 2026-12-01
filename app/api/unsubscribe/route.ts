import { NextResponse, type NextRequest } from "next/server";
import { verifyUnsubscribeToken } from "@/lib/unsubscribe";
import { queryOne } from "@/lib/db";
import { optOut } from "@/lib/consent";
import { hitRateLimit } from "@/lib/auth/rate-limit";
import { metaFromHeaders } from "@/lib/request";
import { config } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * Public unsubscribe endpoint. Handles RFC 8058 one-click POSTs from mail
 * clients (token in the query string) and the confirmation form on /unsubscribe.
 */
export async function POST(req: NextRequest) {
  const meta = metaFromHeaders(req.headers);
  const limit = await hitRateLimit(`unsub:${meta.ip}`, 60, 3600).catch(() => ({ allowed: true }));
  if (!limit.allowed) return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  let token = req.nextUrl.searchParams.get("t") ?? "";
  if (!token) {
    const form = await req.formData().catch(() => null);
    token = String(form?.get("t") ?? "");
  }
  const parsed = verifyUnsubscribeToken(token);
  if (!parsed) return NextResponse.json({ error: "This unsubscribe link is invalid." }, { status: 400 });
  const c = await queryOne<{ id: number; email_normalized: string | null; whatsapp_number: string | null }>("SELECT id, email_normalized, whatsapp_number FROM customers WHERE id = ?", [parsed.customerId]);
  if (c) {
    const value = parsed.channel === "email" ? c.email_normalized : c.whatsapp_number;
    await optOut(c.id, parsed.channel, value ?? "", "unsubscribed", "Unsubscribe link");
  }
  const wantsHtml = (req.headers.get("accept") || "").includes("text/html") && !req.nextUrl.searchParams.get("t");
  if (wantsHtml) return NextResponse.redirect(new URL("/unsubscribe?done=1", config.appUrl()), 303);
  return NextResponse.json({ ok: true });
}
