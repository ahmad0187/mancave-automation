import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import { processQueue } from "@/lib/queue";
import { refreshPendingTemplates } from "@/lib/templates";
import { errorResponse } from "@/lib/api";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorized(req: NextRequest): boolean {
  const secret = env().CRON_SECRET;
  if (!secret) return false;
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || req.headers.get("x-cron-secret") || "";
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(secret).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Bounded queue processing for Hostinger Cron Jobs. Safe to call repeatedly
 * and concurrently. Authenticate with "Authorization: Bearer <CRON_SECRET>".
 */
async function handle(req: NextRequest) {
  if (!env().CRON_SECRET) return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const stats = await processQueue();
    const templatesChecked = await refreshPendingTemplates().catch(() => 0);
    return NextResponse.json({ ok: true, ...stats, templatesChecked });
  } catch (err) {
    return errorResponse(err);
  }
}

export const POST = handle;
export const GET = handle;
