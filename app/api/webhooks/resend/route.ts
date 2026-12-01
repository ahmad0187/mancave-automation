import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { verifyResendSignature } from "@/lib/providers/resend";
import { handleResendWebhook } from "@/lib/webhooks";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (raw.length > 1_000_000) return new NextResponse("Payload too large", { status: 413 });
  if (!env().RESEND_WEBHOOK_SECRET) {
    console.error("[webhook:resend] RESEND_WEBHOOK_SECRET is not set; rejecting unverifiable webhook");
    return new NextResponse("Webhook secret not configured", { status: 503 });
  }
  if (!verifyResendSignature(raw, req.headers)) return new NextResponse("Invalid signature", { status: 401 });
  let ev: unknown;
  try {
    ev = JSON.parse(raw);
  } catch {
    return new NextResponse("Invalid JSON", { status: 400 });
  }
  try {
    const r = await handleResendWebhook(req.headers.get("svix-id")!, ev as Parameters<typeof handleResendWebhook>[1]);
    return NextResponse.json({ ok: true, ...r });
  } catch (err) {
    console.error("[webhook:resend] processing failed", err);
    return new NextResponse("Processing error", { status: 500 });
  }
}
