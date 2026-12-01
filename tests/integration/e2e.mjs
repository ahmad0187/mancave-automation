#!/usr/bin/env node
/**
 * End-to-end integration tests against a running instance and its database.
 * NEVER run against production: it creates users, customers and campaigns.
 *
 *   BASE_URL=http://localhost:3000 node tests/integration/e2e.mjs
 *
 * Requires the app's .env (DATABASE_*, SETUP_TOKEN, CRON_SECRET, SESSION_SECRET,
 * META_APP_SECRET, WHATSAPP_WEBHOOK_VERIFY_TOKEN, RESEND_WEBHOOK_SECRET) and an
 * EMPTY database (the first-time setup flow is tested). Providers must be in
 * simulation mode (no WhatsApp/Resend credentials) unless PHASE=retry.
 */
import crypto from "node:crypto";
import assert from "node:assert/strict";
import mysql from "mysql2/promise";
import { loadEnv, dbConfigFromEnv } from "../../scripts/lib/env.mjs";

loadEnv();
const BASE = (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const PHASE = process.env.PHASE || "main";
const db = await mysql.createConnection({ ...dbConfigFromEnv().config, timezone: "Z" });
const q = async (sql, p = []) => (await db.query(sql, p))[0];

let passed = 0;
const results = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
    results.push(`  ✔ ${name}`);
    console.log(`  ✔ ${name}`);
  } catch (err) {
    results.push(`  ✘ ${name}`);
    console.log(`  ✘ ${name}\n      ${err.message.split("\n").join("\n      ")}`);
    process.exitCode = 1;
  }
}

class Client {
  cookie = "";
  async req(path, { method, body, form, csrf = true, headers = {} } = {}) {
    method = method || (body !== undefined || form ? "POST" : "GET");
    const h = { ...headers };
    if (csrf) h["x-acceltor-request"] = "1";
    if (this.cookie) h.cookie = this.cookie;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) {
      h["content-type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(BASE + path, { method, headers: h, body: payload, redirect: "manual" });
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const [pair] = c.split(";");
      if (/ao_session=/.test(pair)) this.cookie = /=\s*$/.test(pair) || /Max-Age=0|Expires=Thu, 01 Jan 1970/.test(c) ? "" : pair;
    }
    const type = res.headers.get("content-type") || "";
    const data = type.includes("json") ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  }
}

const admin = new Client();
const anon = new Client();
const PASSWORD = "Correct-Horse-42!";

function signMeta(raw) {
  return "sha256=" + crypto.createHmac("sha256", process.env.META_APP_SECRET).update(raw).digest("hex");
}
function signResend(id, raw) {
  const ts = Math.floor(Date.now() / 1000).toString();
  const key = Buffer.from(process.env.RESEND_WEBHOOK_SECRET.replace(/^whsec_/, ""), "base64");
  const sig = crypto.createHmac("sha256", key).update(`${id}.${ts}.${raw}`).digest("base64");
  return { "svix-id": id, "svix-timestamp": ts, "svix-signature": `v1,${sig}`, "content-type": "application/json" };
}
function unsubToken(customerId) {
  const payload = Buffer.from(`${customerId}.email`).toString("base64url");
  const sig = crypto.createHmac("sha256", `unsubscribe:${process.env.SESSION_SECRET}`).update(payload).digest("base64url").slice(0, 32);
  return `${payload}.${sig}`;
}
const cron = (secret = process.env.CRON_SECRET) => anon.req("/api/cron/process", { method: "POST", csrf: false, headers: secret ? { authorization: `Bearer ${secret}` } : {} });

if (PHASE === "main") {
  // ---------------------------------------------------------------- setup/auth
  await test("unauthenticated API access is rejected", async () => {
    const r = await anon.req("/api/customers");
    assert.equal(r.status, 401);
  });
  await test("setup rejects a wrong token", async () => {
    const r = await admin.req("/api/setup", { body: { token: "nope", name: "Owner", email: "owner@mancave.test", password: PASSWORD, confirm: PASSWORD } });
    assert.equal(r.status, 403, JSON.stringify(r.data));
  });
  await test("setup rejects a weak password", async () => {
    const r = await admin.req("/api/setup", { body: { token: process.env.SETUP_TOKEN, name: "Owner", email: "owner@mancave.test", password: "short", confirm: "short" } });
    assert.equal(r.status, 422);
  });
  await test("setup creates the owner and signs in", async () => {
    const r = await admin.req("/api/setup", { body: { token: process.env.SETUP_TOKEN, name: "Owner", email: "owner@mancave.test", password: PASSWORD, confirm: PASSWORD } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.ok(admin.cookie, "session cookie set");
    const [u] = await q("SELECT role, password_hash FROM users WHERE email = 'owner@mancave.test'");
    assert.equal(u.role, "owner");
    assert.match(u.password_hash, /^\$2[aby]\$12\$/, "bcrypt cost 12");
  });
  await test("setup cannot run twice", async () => {
    const r = await anon.req("/api/setup", { body: { token: process.env.SETUP_TOKEN, name: "X", email: "x@mancave.test", password: PASSWORD, confirm: PASSWORD } });
    assert.equal(r.status, 409);
  });
  await test("login rejects wrong password and rate-limits repeated attempts", async () => {
    const c = new Client();
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await c.req("/api/auth/login", { body: { email: "victim@mancave.test", password: "wrong-password" } })).status);
    assert.deepEqual(statuses.slice(0, 5), [401, 401, 401, 401, 401]);
    assert.equal(statuses[5], 429);
  });
  await test("login works and logout invalidates the session", async () => {
    const c = new Client();
    assert.equal((await c.req("/api/auth/login", { body: { email: "owner@mancave.test", password: PASSWORD } })).status, 200);
    const cookie = c.cookie;
    assert.equal((await c.req("/api/customers")).status, 200);
    assert.equal((await c.req("/api/auth/logout", { method: "POST" })).status, 200);
    const stale = new Client();
    stale.cookie = cookie;
    assert.equal((await stale.req("/api/customers")).status, 401, "old cookie must not work after logout");
  });
  await test("mutations without the CSRF header are blocked", async () => {
    const r = await admin.req("/api/customers", { body: { first_name: "Evil" }, csrf: false });
    assert.equal(r.status, 403);
  });
  await test("mutations from a foreign Origin are blocked", async () => {
    const r = await admin.req("/api/customers", { body: { first_name: "Evil" }, headers: { origin: "https://evil.example" } });
    assert.equal(r.status, 403);
  });

  // ---------------------------------------------------------------- customers
  let manualId;
  await test("granting consent without a source is rejected", async () => {
    const r = await admin.req("/api/customers", { body: { first_name: "Ali", email: "ali@example.com", email_consent: "granted" } });
    assert.equal(r.status, 422);
    assert.ok(r.data.fields?.consent_source);
  });
  await test("invalid email and phone are rejected with field errors", async () => {
    const r = await admin.req("/api/customers", { body: { first_name: "Bad", email: "not-an-email", phone: "123", country: "PK" } });
    assert.equal(r.status, 422);
    assert.ok(r.data.fields.email && r.data.fields.phone);
  });
  await test("customer is created with normalized phone and per-channel consent", async () => {
    const r = await admin.req("/api/customers", {
      body: { first_name: "Ali", last_name: "Raza", email: "Ali@Example.com", phone: "0300 1234567", country: "Pakistan", city: "Lahore", tags: ["VIP", "Beard club"], whatsapp_consent: "granted", email_consent: "unknown", consent_source: "In-store form" },
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    manualId = r.data.id;
    const [c] = await q("SELECT * FROM customers WHERE id = ?", [manualId]);
    assert.equal(c.whatsapp_number, "+923001234567");
    assert.equal(c.email_normalized, "ali@example.com");
    assert.equal(c.country, "PK");
    const consents = await q("SELECT channel, status, source FROM customer_consents WHERE customer_id = ?", [manualId]);
    assert.equal(consents.find((x) => x.channel === "whatsapp").status, "granted");
    assert.equal(consents.find((x) => x.channel === "email"), undefined, "email consent not implied by having an email");
  });
  await test("duplicate email is rejected", async () => {
    const r = await admin.req("/api/customers", { body: { first_name: "Dup", email: "ali@example.com" } });
    assert.equal(r.status, 409);
  });
  await test("customer list search, filter and pagination", async () => {
    const r = await admin.req(`/api/customers?filters=${encodeURIComponent(JSON.stringify({ search: "Raza", whatsappConsent: "granted" }))}`);
    assert.equal(r.status, 200);
    assert.equal(r.data.total, 1);
    assert.equal(r.data.rows[0].tags.split("||").length, 2);
  });
  await test("notes and activity history are recorded", async () => {
    assert.equal((await admin.req(`/api/customers/${manualId}/notes`, { body: { body: "Prefers evening appointments" } })).status, 200);
    const acts = await q("SELECT activity_type FROM customer_activity WHERE customer_id = ?", [manualId]);
    assert.ok(acts.some((a) => a.activity_type === "created") && acts.some((a) => a.activity_type === "consent"));
  });

  // ---------------------------------------------------------------- imports
  const csv = [
    "First Name,Last Name,Email,Phone,Country,City,Tags,WhatsApp Consent,Email Consent,Consent Source",
    "Bilal,Ahmed,bilal@example.com,03011112222,PK,Karachi,VIP,yes,yes,Website",
    "Sara,Khan,sara@example.com,+447911123456,UK,London,,no,yes,Website",
    "Broken,Email,not-an-email,,PK,Lahore,,no,no,",
    "Bilal,Dup,bilal@example.com,,PK,Karachi,,no,yes,",
    "Ali,Again,ali@example.com,,PK,Lahore,,no,yes,",
    "Nophone,Person,,12345,PK,Lahore,,yes,no,",
    "Weird,Consent,weird@example.com,,PK,Lahore,,maybe,no,",
    "Usman,Tariq,usman@example.com,3215554444,Pakistan,Islamabad,Barber,yes,no,Signup",
    ...Array.from({ length: 120 }, (_, i) => `Bulk${i},User,bulk${i}@example.com,+92300${String(5000000 + i).padStart(7, "0")},PK,Lahore,Bulk,yes,yes,Bulk signup`),
  ].join("\n");
  let importId;
  await test("rejects non-spreadsheet uploads", async () => {
    const form = new FormData();
    form.append("file", new Blob([Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])]), "customers.csv");
    const r = await admin.req("/api/imports", { method: "POST", form });
    assert.equal(r.status, 422);
  });
  await test("CSV upload returns preview, headers and guessed mapping", async () => {
    const form = new FormData();
    form.append("file", new Blob([csv], { type: "text/csv" }), "customers.csv");
    const r = await admin.req("/api/imports", { method: "POST", form });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    importId = r.data.id;
    assert.equal(r.data.totalRows, 128);
    assert.equal(r.data.preview.length, 20);
    assert.equal(r.data.mapping.email, 2);
    assert.equal(r.data.mapping.whatsapp_consent, 7);
    assert.equal(r.data.mapping.email_consent, 8);
    assert.equal(r.data.mapping.phone, 3);
  });
  const mapping = { first_name: 0, last_name: 1, email: 2, phone: 3, country: 4, city: 5, tags: 6, whatsapp_consent: 7, email_consent: 8, consent_source: 9 };
  await test("consent import requires a consent source", async () => {
    const r = await admin.req(`/api/imports/${importId}/analyze`, { body: { mapping, options: { duplicateStrategy: "skip", defaultCountry: "PK", whatsappConsent: "from_column", emailConsent: "from_column" } } });
    assert.equal(r.status, 422);
  });
  await test("analysis detects invalid rows, in-file and existing duplicates", async () => {
    const r = await admin.req(`/api/imports/${importId}/analyze`, {
      body: { mapping, options: { duplicateStrategy: "skip", defaultCountry: "PK", whatsappConsent: "from_column", emailConsent: "from_column", consentSource: "Store signup", addTags: ["Import test"] } },
    });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const s = r.data;
    assert.equal(s.total, 128);
    assert.equal(s.invalid, 3, JSON.stringify(s.issues)); // bad email, bad phone, unknown consent value
    assert.equal(s.duplicate, 2, JSON.stringify(s.issues)); // in-file bilal + existing ali
    assert.equal(s.create, 123);
    assert.ok(s.issues.some((i) => /Duplicate of row 2/.test(i.message)));
    assert.ok(s.issues.some((i) => /existing customer/.test(i.message)));
  });
  await test("import commits in chunks and reports results", async () => {
    let r;
    for (let i = 0; i < 10; i++) {
      r = await admin.req(`/api/imports/${importId}/commit`, { method: "POST" });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      if (r.data.done) break;
    }
    assert.equal(r.data.done, true);
    const res = r.data.results;
    assert.deepEqual([res.created_count, res.updated_count, res.skipped_count, res.invalid_count, res.failed_count], [123, 0, 2, 3, 0]);
    const [imp] = await q("SELECT status, raw_rows FROM imports WHERE id = ?", [importId]);
    assert.equal(imp.status, "completed");
    assert.equal(imp.raw_rows, null, "uploaded rows are discarded after import");
  });
  await test("imported data is normalized with separate consent records", async () => {
    const [sara] = await q("SELECT * FROM customers WHERE email_normalized = 'sara@example.com'");
    assert.equal(sara.whatsapp_number, "+447911123456");
    assert.equal(sara.country, "GB");
    const cs = await q("SELECT channel, status FROM customer_consents WHERE customer_id = ?", [sara.id]);
    assert.equal(cs.find((c) => c.channel === "email").status, "granted");
    assert.equal(cs.find((c) => c.channel === "whatsapp").status, "revoked");
    const [usman] = await q("SELECT whatsapp_number FROM customers WHERE email_normalized = 'usman@example.com'");
    assert.equal(usman.whatsapp_number, "+923215554444");
  });
  await test("committing twice does not import twice", async () => {
    const r = await admin.req(`/api/imports/${importId}/commit`, { method: "POST" });
    assert.equal(r.data.done, true);
    const [n] = await q("SELECT COUNT(*) AS n FROM customers");
    assert.equal(Number(n.n), 124);
  });
  await test("error report CSV lists rejected rows", async () => {
    const r = await admin.req(`/api/imports/${importId}/errors`);
    assert.equal(r.status, 200);
    assert.match(r.data, /not a valid email/);
    assert.equal(r.data.trim().split(/\r?\n/).length, 6);
  });
  await test("re-import with 'update' strategy updates existing customers without blanking fields", async () => {
    const form = new FormData();
    form.append("file", new Blob(["Email,City\nsara@example.com,Manchester\n"], { type: "text/csv" }), "update.csv");
    const up = await admin.req("/api/imports", { method: "POST", form });
    const id = up.data.id;
    const a = await admin.req(`/api/imports/${id}/analyze`, { body: { mapping: { email: 0, city: 1 }, options: { duplicateStrategy: "update" } } });
    assert.equal(a.data.update, 1);
    const c = await admin.req(`/api/imports/${id}/commit`, { method: "POST" });
    assert.equal(c.data.results.updated_count, 1);
    const [sara] = await q("SELECT city, whatsapp_number FROM customers WHERE email_normalized = 'sara@example.com'");
    assert.equal(sara.city, "Manchester");
    assert.equal(sara.whatsapp_number, "+447911123456");
  });
  await test("Excel (.xlsx) files import", async () => {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet([["Name", "E-mail", "Mobile"], ["Hamza Ali", "hamza@example.com", "+923339998877"]]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Customers");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    const form = new FormData();
    form.append("file", new Blob([buf]), "list.xlsx");
    const up = await admin.req("/api/imports", { method: "POST", form });
    assert.equal(up.status, 200, JSON.stringify(up.data));
    assert.equal(up.data.mapping.full_name, 0);
    assert.equal(up.data.mapping.email, 1);
    const a = await admin.req(`/api/imports/${up.data.id}/analyze`, { body: { mapping: up.data.mapping, options: {} } });
    assert.equal(a.data.create, 1);
    await admin.req(`/api/imports/${up.data.id}/commit`, { method: "POST" });
    const [h] = await q("SELECT first_name, last_name FROM customers WHERE email_normalized = 'hamza@example.com'");
    assert.deepEqual([h.first_name, h.last_name], ["Hamza", "Ali"]);
  });

  // ---------------------------------------------------------------- segments
  let segmentId;
  await test("segment counts reflect filters and channel eligibility", async () => {
    const r = await admin.req("/api/segments/count", { body: { filters: { cities: ["lahore"] } } });
    assert.equal(r.status, 200);
    assert.equal(r.data.total, 121); // 120 bulk + Ali
    assert.equal(r.data.emailEligible, 120);
    assert.equal(r.data.whatsappEligible, 121);
  });
  await test("segments are saved and reusable", async () => {
    const tag = (await q("SELECT id FROM tags WHERE name = 'Bulk'"))[0].id;
    const r = await admin.req("/api/segments", { body: { name: "Lahore bulk", description: "test", filters: { tagIds: [tag], cities: ["Lahore"] } } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    segmentId = r.data.id;
    const dup = await admin.req("/api/segments", { body: { name: "Lahore bulk", filters: {} } });
    assert.equal(dup.status, 409);
  });

  // ---------------------------------------------------------------- templates
  let emailTpl, waTpl;
  await test("email template validates unknown variables", async () => {
    const r = await admin.req("/api/templates", { body: { name: "Bad", channel: "email", subject: "Hi {{nickname}}", body: "x" } });
    assert.equal(r.status, 422);
  });
  await test("email and WhatsApp templates are created", async () => {
    let r = await admin.req("/api/templates", { body: { name: "Winter offer", channel: "email", subject: "{{first_name|Friend}}, 20% off <beard> care", body: "Hi {{first_name}},\n\nSee you in {{city}}!" } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    emailTpl = r.data.id;
    r = await admin.req("/api/templates", { body: { name: "WA offer", channel: "whatsapp", body: "Hi {{1}}, our {{2}} branch has a deal!", meta_template_name: "winter_offer", meta_language: "en_US", meta_category: "MARKETING", meta_param_mapping: ["first_name"] } });
    assert.equal(r.status, 422, "mapping must cover every placeholder");
    r = await admin.req("/api/templates", { body: { name: "WA offer", channel: "whatsapp", body: "Hi {{1}}, our {{2}} branch has a deal!", meta_template_name: "winter_offer", meta_language: "en_US", meta_category: "MARKETING", meta_param_mapping: ["first_name", "city"] } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    waTpl = r.data.id;
    const [t] = await q("SELECT meta_status FROM message_templates WHERE id = ?", [waTpl]);
    assert.equal(t.meta_status, "NOT_SUBMITTED", "local templates are never assumed approved");
  });

  // ---------------------------------------------------------------- email campaign
  let emailCampaign;
  await test("email campaign draft shows selected/eligible/excluded counts", async () => {
    const r = await admin.req("/api/campaigns", { body: { name: "Email test", channel: "email", audience_type: "all", template_id: emailTpl, subject: "{{first_name|Friend}}, 20% off <beard> care", body: "Hi {{first_name}},\n\nSee you in {{city}}!" } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    emailCampaign = r.data.id;
    const a = await admin.req(`/api/campaigns/${emailCampaign}/audience`);
    assert.equal(a.data.selected, 125);
    assert.equal(a.data.eligible, 122); // bulk 120 + bilal + sara
    assert.equal(a.data.excluded, 3);
    assert.ok(a.data.reasons.some((x) => x.reason === "No email marketing consent"));
    assert.equal(a.data.check.simulated, true);
  });
  await test("preview escapes personalization in HTML and adds unsubscribe footer", async () => {
    const r = await admin.req(`/api/campaigns/${emailCampaign}/preview`);
    assert.match(r.data.subject, /Ahmed, 20% off <beard> care/);
    assert.match(r.data.html, /Unsubscribe/);
    assert.match(r.data.text, /Unsubscribe:/);
  });
  await test("test email in simulation mode is clearly labelled", async () => {
    const r = await admin.req(`/api/campaigns/${emailCampaign}/test`, { body: { to: "owner@mancave.test" } });
    assert.equal(r.status, 200);
    assert.equal(r.data.simulated, true);
    assert.match(r.data.message, /Simulated only/);
  });
  await test("launch requires explicit confirmation", async () => {
    const r = await admin.req(`/api/campaigns/${emailCampaign}/launch`, { body: { mode: "now" } });
    assert.equal(r.status, 422);
  });
  await test("launch snapshots recipients and queues the campaign", async () => {
    const r = await admin.req(`/api/campaigns/${emailCampaign}/launch`, { body: { mode: "now", confirm: true } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.eligible, 122);
    const again = await admin.req(`/api/campaigns/${emailCampaign}/launch`, { body: { mode: "now", confirm: true } });
    assert.equal(again.status, 409, "cannot launch twice");
  });
  await test("cron endpoint requires the secret", async () => {
    assert.equal((await cron(null)).status, 401);
    assert.equal((await cron("wrong")).status, 401);
  });
  await test("consent revoked after launch is enforced at send time", async () => {
    const [bilal] = await q("SELECT id FROM customers WHERE email_normalized = 'bilal@example.com'");
    await admin.req(`/api/customers/${bilal.id}/consent`, { body: { action: "opt_out", channel: "email" } });
    const [sup] = await q("SELECT reason FROM suppression_list WHERE channel = 'email' AND value = 'bilal@example.com'");
    assert.equal(sup.reason, "unsubscribed");
    globalThis.__bilal = bilal.id;
  });
  await test("concurrent cron runs process the queue in bounded batches without duplicates", async () => {
    const runs = await Promise.all([cron(), cron(), cron()]);
    for (const r of runs) {
      assert.equal(r.status, 200, JSON.stringify(r.data));
      assert.ok(r.data.claimed <= 40, "bounded batch");
    }
    for (let i = 0; i < 6; i++) await cron();
    const dup = await q("SELECT campaign_recipient_id, COUNT(*) AS n FROM messages WHERE campaign_id = ? GROUP BY campaign_recipient_id HAVING n > 1", [emailCampaign]);
    assert.equal(dup.length, 0, "no recipient got two messages");
    const counts = Object.fromEntries((await q("SELECT status, COUNT(*) AS n FROM campaign_recipients WHERE campaign_id = ? GROUP BY status", [emailCampaign])).map((r) => [r.status, Number(r.n)]));
    assert.equal(counts.simulated, 121, JSON.stringify(counts));
    assert.equal(counts.skipped, 4, JSON.stringify(counts)); // 3 at launch + bilal at send time
    const [b] = await q("SELECT status, skip_reason FROM campaign_recipients WHERE campaign_id = ? AND customer_id = ?", [emailCampaign, globalThis.__bilal]);
    assert.equal(b.status, "skipped");
    assert.match(b.skip_reason, /checked at send time/);
    const [c] = await q("SELECT status FROM campaigns WHERE id = ?", [emailCampaign]);
    assert.equal(c.status, "completed");
  });
  await test("simulated messages are never counted as delivered", async () => {
    const [m] = await q("SELECT COUNT(*) AS n FROM messages WHERE campaign_id = ? AND status IN ('delivered','read')", [emailCampaign]);
    assert.equal(Number(m.n), 0);
  });

  // ---------------------------------------------------------------- whatsapp campaign
  let waCampaign;
  await test("WhatsApp campaign requires a template and sends in simulation", async () => {
    let r = await admin.req("/api/campaigns", { body: { name: "WA test", channel: "whatsapp", audience_type: "segment", segment_id: segmentId } });
    waCampaign = r.data.id;
    let a = await admin.req(`/api/campaigns/${waCampaign}/audience`);
    assert.equal(a.data.check.ok, false);
    r = await admin.req(`/api/campaigns/${waCampaign}`, { method: "PUT", body: { name: "WA test", channel: "whatsapp", audience_type: "segment", segment_id: segmentId, template_id: waTpl } });
    assert.equal(r.status, 200);
    a = await admin.req(`/api/campaigns/${waCampaign}/audience`);
    assert.equal(a.data.check.ok, true, JSON.stringify(a.data.check));
    assert.equal(a.data.eligible, 120);
    const p = await admin.req(`/api/campaigns/${waCampaign}/preview`);
    assert.equal(p.data.text, "Hi Ahmed, our Lahore branch has a deal!");
    const l = await admin.req(`/api/campaigns/${waCampaign}/launch`, { body: { mode: "now", confirm: true } });
    assert.equal(l.status, 200, JSON.stringify(l.data));
  });
  await test("pause stops sending; resume continues; cancel cancels the rest", async () => {
    assert.equal((await admin.req(`/api/campaigns/${waCampaign}/action`, { body: { action: "pause" } })).status, 200);
    const r = await cron();
    assert.equal(r.data.claimed, 0, "paused campaign is not processed");
    assert.equal((await admin.req(`/api/campaigns/${waCampaign}/action`, { body: { action: "resume" } })).status, 200);
    await cron();
    const sent = (await q("SELECT COUNT(*) AS n FROM campaign_recipients WHERE campaign_id = ? AND status = 'simulated'", [waCampaign]))[0].n;
    assert.ok(Number(sent) > 0 && Number(sent) < 120, `partial progress (${sent})`);
    assert.equal((await admin.req(`/api/campaigns/${waCampaign}/action`, { body: { action: "cancel" } })).status, 200);
    await cron();
    const counts = Object.fromEntries((await q("SELECT status, COUNT(*) AS n FROM campaign_recipients WHERE campaign_id = ? GROUP BY status", [waCampaign])).map((x) => [x.status, Number(x.n)]));
    assert.equal(counts.simulated + counts.cancelled, 120, JSON.stringify(counts));
  });
  await test("scheduled campaigns wait until their time", async () => {
    const d = await admin.req(`/api/campaigns/${waCampaign}/action`, { body: { action: "duplicate" } });
    const id = d.data.id;
    const future = new Date(Date.now() + 3 * 3600_000);
    const local = new Intl.DateTimeFormat("sv-SE", { timeZone: process.env.APP_TIMEZONE || "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(future).replace(" ", "T");
    const l = await admin.req(`/api/campaigns/${id}/launch`, { body: { mode: "schedule", scheduledLocal: local, confirm: true } });
    assert.equal(l.status, 200, JSON.stringify(l.data));
    await cron();
    const [c] = await q("SELECT status, scheduled_at FROM campaigns WHERE id = ?", [id]);
    assert.equal(c.status, "scheduled");
    assert.ok(Math.abs(new Date(c.scheduled_at).getTime() - future.getTime()) < 120_000, "time zone conversion is correct");
    await admin.req(`/api/campaigns/${id}/action`, { body: { action: "cancel" } });
  });

  // ---------------------------------------------------------------- webhooks
  await test("WhatsApp webhook verification challenge", async () => {
    const ok = await anon.req(`/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN}&hub.challenge=12345`, { csrf: false });
    assert.equal(ok.status, 200);
    assert.equal(ok.data, "12345");
    const bad = await anon.req("/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1", { csrf: false });
    assert.equal(bad.status, 403);
  });
  await test("unsigned or wrongly signed WhatsApp webhooks are rejected", async () => {
    const raw = JSON.stringify({ entry: [] });
    assert.equal((await anon.req("/api/webhooks/whatsapp", { method: "POST", csrf: false, body: JSON.parse(raw) })).status, 401);
    assert.equal((await anon.req("/api/webhooks/whatsapp", { method: "POST", csrf: false, body: JSON.parse(raw), headers: { "x-hub-signature-256": "sha256=" + "0".repeat(64) } })).status, 401);
  });
  // A "real" provider message (as if sent while connected) to exercise status updates.
  const [cust] = await q("SELECT id, whatsapp_number FROM customers WHERE email_normalized = 'bulk1@example.com'");
  const [rcp] = await q("SELECT id FROM campaign_recipients WHERE campaign_id = ? AND customer_id = ?", [waCampaign, cust.id]);
  await q("UPDATE campaign_recipients SET status = 'sent', provider_message_id = 'wamid.TEST1' WHERE id = ?", [rcp.id]);
  await q("INSERT INTO messages (channel, provider, provider_message_id, customer_id, campaign_id, campaign_recipient_id, to_address, status, sent_at) VALUES ('whatsapp','whatsapp','wamid.TEST1',?,?,?,?, 'sent', UTC_TIMESTAMP())", [cust.id, waCampaign, rcp.id, cust.whatsapp_number]);
  const waEvent = (status, ts) => ({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value: { statuses: [{ id: "wamid.TEST1", status, timestamp: String(ts), recipient_id: cust.whatsapp_number.slice(1) }] } }] }] });
  const postWa = (payload) => {
    const raw = JSON.stringify(payload);
    return fetch(`${BASE}/api/webhooks/whatsapp`, { method: "POST", body: raw, headers: { "content-type": "application/json", "x-hub-signature-256": signMeta(raw) } }).then(async (r) => ({ status: r.status, data: await r.json() }));
  };
  await test("signed status webhooks update the recipient and are idempotent", async () => {
    const now = Math.floor(Date.now() / 1000);
    let r = await postWa(waEvent("delivered", now));
    assert.equal(r.status, 200, JSON.stringify(r.data));
    r = await postWa(waEvent("delivered", now));
    assert.equal(r.data.duplicates, 1);
    await postWa(waEvent("read", now + 5));
    await postWa(waEvent("delivered", now + 1)); // late/out-of-order: must not downgrade
    const [x] = await q("SELECT status, delivered_at, read_at FROM campaign_recipients WHERE id = ?", [rcp.id]);
    assert.equal(x.status, "read");
    assert.ok(x.delivered_at && x.read_at);
    const [n] = await q("SELECT COUNT(*) AS n FROM webhook_events WHERE event_key LIKE 'status:wamid.TEST1:%'");
    assert.equal(Number(n.n), 2, "delivered + read stored once each");
  });
  await test("inbound STOP reply opts the customer out immediately", async () => {
    const payload = { object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value: { messages: [{ id: "wamid.IN1", from: cust.whatsapp_number.slice(1), timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body: "STOP" } }] } }] }] };
    const r = await postWa(payload);
    assert.equal(r.data.optOuts, 1);
    const [c] = await q("SELECT whatsapp_opted_out FROM customers WHERE id = ?", [cust.id]);
    assert.equal(c.whatsapp_opted_out, 1);
    const [cs] = await q("SELECT status FROM customer_consents WHERE customer_id = ? AND channel = 'whatsapp'", [cust.id]);
    assert.equal(cs.status, "revoked");
    const [s] = await q("SELECT reason FROM suppression_list WHERE channel = 'whatsapp' AND value = ?", [cust.whatsapp_number]);
    assert.equal(s.reason, "opt_out");
  });
  await test("Resend webhooks: signature check, delivery, hard bounce suppression, complaint", async () => {
    const mk = async (emailAddr, pid) => {
      const [c] = await q("SELECT id FROM customers WHERE email_normalized = ?", [emailAddr]);
      const [r] = await q("SELECT id FROM campaign_recipients WHERE campaign_id = ? AND customer_id = ?", [emailCampaign, c.id]);
      await q("UPDATE campaign_recipients SET status = 'sent', provider_message_id = ? WHERE id = ?", [pid, r.id]);
      await q("UPDATE messages SET provider = 'resend', provider_message_id = ?, status = 'sent' WHERE campaign_recipient_id = ?", [pid, r.id]);
      return { cid: c.id, rid: r.id };
    };
    const a = await mk("bulk2@example.com", "re_1");
    const b = await mk("bulk3@example.com", "re_2");
    const c = await mk("bulk4@example.com", "re_3");
    const send = (id, ev) => {
      const raw = JSON.stringify(ev);
      return fetch(`${BASE}/api/webhooks/resend`, { method: "POST", body: raw, headers: signResend(id, raw) }).then((r) => r.status);
    };
    const bad = await fetch(`${BASE}/api/webhooks/resend`, { method: "POST", body: "{}", headers: { "svix-id": "x", "svix-timestamp": String(Math.floor(Date.now() / 1000)), "svix-signature": "v1,AAAA" } });
    assert.equal(bad.status, 401);
    assert.equal(await send("msg_1", { type: "email.delivered", created_at: new Date().toISOString(), data: { email_id: "re_1", to: ["bulk2@example.com"] } }), 200);
    assert.equal(await send("msg_1", { type: "email.delivered", created_at: new Date().toISOString(), data: { email_id: "re_1", to: ["bulk2@example.com"] } }), 200);
    await send("msg_2", { type: "email.bounced", created_at: new Date().toISOString(), data: { email_id: "re_2", to: ["bulk3@example.com"], bounce: { type: "Permanent", message: "Mailbox does not exist" } } });
    await send("msg_3", { type: "email.delivered", created_at: new Date().toISOString(), data: { email_id: "re_3", to: ["bulk4@example.com"] } });
    await send("msg_4", { type: "email.complained", created_at: new Date().toISOString(), data: { email_id: "re_3", to: ["bulk4@example.com"] } });
    const st = async (rid) => (await q("SELECT status FROM campaign_recipients WHERE id = ?", [rid]))[0].status;
    assert.equal(await st(a.rid), "delivered");
    assert.equal(await st(b.rid), "bounced");
    assert.equal(await st(c.rid), "complained");
    assert.equal((await q("SELECT COUNT(*) AS n FROM suppression_list WHERE value IN ('bulk3@example.com','bulk4@example.com')"))[0].n, 2);
    const [u] = await q("SELECT email_unsubscribed FROM customers WHERE id = ?", [c.cid]);
    assert.equal(u.email_unsubscribed, 1, "complaint unsubscribes");
    assert.equal(Number((await q("SELECT COUNT(*) AS n FROM webhook_events WHERE provider = 'resend' AND event_key = 'msg_1'"))[0].n), 1);
  });
  await test("analytics separate accepted from delivered", async () => {
    const r = await admin.req("/api/analytics/export");
    assert.equal(r.status, 200);
    assert.match(r.data, /Accepted by provider,Delivered/);
  });

  // ---------------------------------------------------------------- unsubscribe
  await test("one-click unsubscribe works with a valid token and rejects forged ones", async () => {
    const [c] = await q("SELECT id FROM customers WHERE email_normalized = 'bulk5@example.com'");
    const bad = await fetch(`${BASE}/api/unsubscribe?t=${encodeURIComponent(unsubToken(c.id).replace(/.$/, "x"))}`, { method: "POST" });
    assert.equal(bad.status, 400);
    const ok = await fetch(`${BASE}/api/unsubscribe?t=${encodeURIComponent(unsubToken(c.id))}`, { method: "POST", body: "List-Unsubscribe=One-Click", headers: { "content-type": "application/x-www-form-urlencoded" } });
    assert.equal(ok.status, 200);
    const [x] = await q("SELECT email_unsubscribed FROM customers WHERE id = ?", [c.id]);
    assert.equal(x.email_unsubscribed, 1);
  });
  await test("opted-out customers cannot be re-consented by a normal edit", async () => {
    const [c] = await q("SELECT id FROM customers WHERE email_normalized = 'bulk5@example.com'");
    const r = await admin.req(`/api/customers/${c.id}`, { method: "PUT", body: { first_name: "Bulk5", email: "bulk5@example.com", email_consent: "granted", consent_source: "x" } });
    assert.equal(r.status, 409, JSON.stringify(r.data));
    const ok = await admin.req(`/api/customers/${c.id}/consent`, { body: { action: "record_consent", channel: "email", source: "Customer re-subscribed in store", evidence: "Signed form #77" } });
    assert.equal(ok.status, 200);
    const [x] = await q("SELECT email_unsubscribed FROM customers WHERE id = ?", [c.id]);
    assert.equal(x.email_unsubscribed, 0);
  });

  // ---------------------------------------------------------------- RBAC & secrets
  await test("viewer role cannot modify data or see settings", async () => {
    const r = await admin.req("/api/users", { body: { name: "Viewer", email: "viewer@mancave.test", role: "viewer", password: PASSWORD } });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    const v = new Client();
    await v.req("/api/auth/login", { body: { email: "viewer@mancave.test", password: PASSWORD } });
    assert.equal((await v.req("/api/customers")).status, 200);
    assert.equal((await v.req("/api/customers", { body: { first_name: "No" } })).status, 403);
    assert.equal((await v.req("/api/settings")).status, 403);
    assert.equal((await v.req(`/api/campaigns/${emailCampaign}/launch`, { body: { mode: "now", confirm: true } })).status, 403);
  });
  await test("secrets never appear in pages", async () => {
    const pages = ["/settings?tab=integrations", "/dashboard", "/campaigns", "/login"];
    const secrets = [process.env.SESSION_SECRET, process.env.CRON_SECRET, process.env.META_APP_SECRET, process.env.SETUP_TOKEN, process.env.RESEND_WEBHOOK_SECRET, process.env.DATABASE_PASSWORD, process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN].filter(Boolean);
    for (const p of pages) {
      const r = await admin.req(p);
      for (const s of secrets) assert.ok(!String(r.data).includes(s), `${p} leaks a secret`);
    }
  });
  await test("audit log records security-relevant actions", async () => {
    const actions = (await q("SELECT DISTINCT action FROM audit_logs")).map((r) => r.action);
    for (const a of ["setup.owner_created", "auth.login_failed", "auth.login_rate_limited", "customer.created", "import.completed", "campaign.launched", "campaign.pause", "user.created"]) assert.ok(actions.includes(a), `missing ${a}`);
  });
}

if (PHASE === "retry") {
  // Server must run with fake WhatsApp credentials and no network route to Meta.
  await test("transient provider failures retry with backoff, then fail permanently", async () => {
    await admin.req("/api/auth/login", { body: { email: "owner@mancave.test", password: PASSWORD } });
    const [seg] = await q("SELECT id FROM segments LIMIT 1");
    const [tpl] = await q("SELECT id FROM message_templates WHERE channel = 'whatsapp' LIMIT 1");
    await q("UPDATE message_templates SET meta_status = 'APPROVED' WHERE id = ?", [tpl.id]);
    const c = await admin.req("/api/campaigns", { body: { name: "Retry test", channel: "whatsapp", audience_type: "customers", customer_ids: [(await q("SELECT id FROM customers WHERE email_normalized = 'bulk10@example.com'"))[0].id], template_id: tpl.id } });
    void seg;
    const l = await admin.req(`/api/campaigns/${c.data.id}/launch`, { body: { mode: "now", confirm: true } });
    assert.equal(l.status, 200, JSON.stringify(l.data));
    assert.equal(l.data.simulated, false);
    const r1 = await cron();
    assert.ok(r1.data.retried >= 1, JSON.stringify(r1.data));
    let [rec] = await q("SELECT status, attempts, next_attempt_at, last_error_code FROM campaign_recipients WHERE campaign_id = ?", [c.data.id]);
    assert.equal(rec.status, "retry");
    assert.equal(rec.attempts, 1);
    assert.ok(new Date(rec.next_attempt_at) > new Date(), "next attempt in the future");
    const r2 = await cron();
    assert.equal(r2.data.claimed, 0, "not retried before backoff expires");
    for (let i = 0; i < 6; i++) {
      await q("UPDATE campaign_recipients SET next_attempt_at = UTC_TIMESTAMP() - INTERVAL 1 SECOND WHERE campaign_id = ? AND status = 'retry'", [c.data.id]);
      await cron();
    }
    [rec] = await q("SELECT status, attempts, last_error FROM campaign_recipients WHERE campaign_id = ?", [c.data.id]);
    assert.equal(rec.status, "failed");
    assert.equal(rec.attempts, 5);
    assert.match(rec.last_error, /Gave up after 5 attempts/);
    const [m] = await q("SELECT COUNT(*) AS n FROM messages WHERE campaign_id = ?", [c.data.id]);
    assert.equal(Number(m.n), 0, "no message recorded as sent");
  });
}

await db.end();
console.log(`\n${passed} passed, ${results.length - passed} failed`);
