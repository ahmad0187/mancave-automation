import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { verifyMetaSignature } from "@/lib/providers/whatsapp";
import { handleWhatsAppWebhook } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

/** Meta webhook verification challenge. */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const expected = env().WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  const token = sp.get("hub.verify_token") ?? "";
  const ok =
    sp.get("hub.mode") === "subscribe" &&
    !!expected &&
    crypto.timingSafeEqual(crypto.createHash("sha256").update(token).digest(), crypto.createHash("sha256").update(expected).digest());
  if (!ok) return new NextResponse("Forbidden", { status: 403 });
  return new NextResponse(sp.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
}

/** Status updates and inbound messages. Signature-verified and idempotent. */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (raw.length > 1_000_000) return new NextResponse("Payload too large", { status: 413 });
  if (!env().META_APP_SECRET) {
    console.error("[webhook:whatsapp] META_APP_SECRET is not set; rejecting unverifiable webhook");
    return new NextResponse("Webhook secret not configured", { status: 503 });
  }
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"))) {
    return new NextResponse("Invalid signature", { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new NextResponse("Invalid JSON", { status: 400 });
  }
  try {
    const result = await handleWhatsAppWebhook(payload as Parameters<typeof handleWhatsAppWebhook>[0]);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    console.error("[webhook:whatsapp] processing failed", err);
    // 500 makes Meta retry later; events already stored are de-duplicated.
    return new NextResponse("Processing error", { status: 500 });
  }
}
