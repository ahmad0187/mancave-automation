#!/usr/bin/env node
// Triggers one bounded queue-processing run by calling the protected endpoint.
// Hostinger Cron Jobs can run either this script or an equivalent curl command.
// Usage: node scripts/cron.mjs   (reads NEXT_PUBLIC_APP_URL and CRON_SECRET from env/.env)
import { loadEnv } from "./lib/env.mjs";

loadEnv();
const base = (process.env.CRON_TARGET_URL || process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
const secret = process.env.CRON_SECRET;
if (!base || !secret) {
  console.error("[cron] NEXT_PUBLIC_APP_URL (or CRON_TARGET_URL) and CRON_SECRET are required.");
  process.exit(1);
}
const res = await fetch(`${base}/api/cron/process`, {
  method: "POST",
  headers: { Authorization: `Bearer ${secret}` },
  signal: AbortSignal.timeout(110_000),
}).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }));
const body = await res.text();
console.log(`[cron] ${new Date().toISOString()} HTTP ${res.status} ${body.slice(0, 500)}`);
process.exit(res.ok ? 0 : 1);
