import "server-only";
import { z } from "zod";
import { execute, query, queryOne, transaction, parseJson, placeholders, type DbConn, pool } from "../db";
import { normalizeCountry, normalizeEmail, normalizePhone } from "../phone";
import { ensureTags } from "../customers";
import { setConsent } from "../consent";
import { CUSTOMER_STATUSES } from "../segments";
import { ApiError } from "../api";
import type { ColumnMapping, ImportField } from "./parse";
import { IMPORT_FIELDS } from "./parse";

const consentMode = z.enum(["none", "from_column", "all_granted"]);

export const importOptionsSchema = z
  .object({
    duplicateStrategy: z.enum(["skip", "update"]).default("skip"),
    defaultCountry: z.string().trim().max(2).default(""),
    defaultStatus: z.enum(CUSTOMER_STATUSES).default("active"),
    whatsappConsent: consentMode.default("none"),
    emailConsent: consentMode.default("none"),
    consentSource: z.string().trim().max(255).default(""),
    consentAttestation: z.boolean().default(false),
    addTags: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  })
  .superRefine((o, ctx) => {
    const granting = o.whatsappConsent !== "none" || o.emailConsent !== "none";
    if (granting && !o.consentSource) {
      ctx.addIssue({ code: "custom", path: ["consentSource"], message: "Describe where consent was collected (required when importing consent)." });
    }
    if ((o.whatsappConsent === "all_granted" || o.emailConsent === "all_granted") && !o.consentAttestation) {
      ctx.addIssue({ code: "custom", path: ["consentAttestation"], message: "Confirm that every customer in this file gave consent." });
    }
  });

export type ImportOptions = z.infer<typeof importOptionsSchema>;

export const mappingSchema = z
  .record(z.string(), z.number().int().min(0).max(99).nullable())
  .transform((m) => {
    const allowed = new Set(IMPORT_FIELDS.map((f) => f.key as string));
    const out: ColumnMapping = {};
    for (const [k, v] of Object.entries(m)) if (allowed.has(k) && v !== null) out[k as ImportField] = v;
    return out;
  })
  .refine((m) => m.email !== undefined || m.phone !== undefined || m.whatsapp_number !== undefined, {
    message: "Map at least one contact column: email, phone, or WhatsApp number.",
  });

type RowData = {
  first_name: string | null;
  last_name: string | null;
  full_name: string | null;
  phone: string | null;
  whatsapp_number: string | null;
  email: string | null;
  email_normalized: string | null;
  country: string | null;
  city: string | null;
  status: (typeof CUSTOMER_STATUSES)[number] | null;
  tags: string[];
  whatsapp_consent: "granted" | "revoked" | null;
  email_consent: "granted" | "revoked" | null;
  consent_date: Date | null;
  consent_source: string | null;
};

export type RowPlan = {
  rowNo: number;
  kind: "create" | "update" | "duplicate" | "invalid";
  data?: RowData;
  existingId?: number;
  message?: string;
  raw: Record<string, string>;
};

const YES = new Set(["yes", "y", "true", "1", "granted", "opted in", "opt-in", "optin", "subscribed", "agree", "agreed", "x", "✓"]);
const NO = new Set(["no", "n", "false", "0", "revoked", "opted out", "opt-out", "optout", "unsubscribed", "declined"]);

function parseConsent(v: string): "granted" | "revoked" | null | "invalid" {
  const s = v.trim().toLowerCase();
  if (!s) return null;
  if (YES.has(s)) return "granted";
  if (NO.has(s)) return "revoked";
  return "invalid";
}

function parseDate(v: string): Date | null | "invalid" {
  const s = v.trim();
  if (!s) return null;
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // DD/MM/YYYY
  const d = m ? new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]))) : new Date(s);
  if (Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 86400_000 || d.getUTCFullYear() < 1990) return "invalid";
  return d;
}

/** Validates and normalizes one row. Pure function (no DB). */
export function validateRow(cells: string[], mapping: ColumnMapping, options: ImportOptions, headers: string[], rowNo: number): RowPlan {
  const get = (f: ImportField) => (mapping[f] !== undefined ? (cells[mapping[f]!] ?? "").trim() : "");
  const raw = Object.fromEntries(headers.map((h, i) => [h, cells[i] ?? ""]));
  const errors: string[] = [];

  let first = get("first_name");
  let last = get("last_name");
  const full = get("full_name");
  if (!first && !last && full) {
    const parts = full.split(/\s+/);
    first = parts.shift() ?? "";
    last = parts.join(" ");
  }

  const countryRaw = get("country");
  const country = countryRaw ? normalizeCountry(countryRaw) : null;
  if (countryRaw && !country) errors.push(`Unknown country "${countryRaw}"`);
  const phoneCountry = country ?? (options.defaultCountry ? options.defaultCountry.toUpperCase() : null);

  const phoneRes = normalizePhone(get("phone"), phoneCountry);
  if (phoneRes && !phoneRes.ok) errors.push(`Phone: ${phoneRes.error}`);
  const waSource = mapping.whatsapp_number !== undefined && get("whatsapp_number") ? get("whatsapp_number") : get("phone");
  const waRes = mapping.whatsapp_number !== undefined && get("whatsapp_number") ? normalizePhone(waSource, phoneCountry) : phoneRes;
  if (waRes && !waRes.ok && waRes !== phoneRes) errors.push(`WhatsApp: ${waRes.error}`);

  const emailRes = normalizeEmail(get("email"));
  if (emailRes && !emailRes.ok) errors.push(`Email: ${emailRes.error}`);

  const statusRaw = get("status").toLowerCase().replace(/[\s-]+/g, "_");
  let status: RowData["status"] = null;
  if (statusRaw) {
    if ((CUSTOMER_STATUSES as readonly string[]).includes(statusRaw)) status = statusRaw as RowData["status"];
    else errors.push(`Unknown status "${get("status")}" (use lead, active, inactive, vip, do_not_contact)`);
  }

  const consentFor = (mode: ImportOptions["whatsappConsent"], field: ImportField, label: string) => {
    if (mode === "none") return null;
    if (mode === "all_granted") return "granted" as const;
    if (mapping[field] === undefined) {
      errors.push(`${label} consent column is not mapped`);
      return null;
    }
    const c = parseConsent(get(field));
    if (c === "invalid") {
      errors.push(`${label} consent value "${get(field)}" is not recognised (use yes/no)`);
      return null;
    }
    return c;
  };
  const whatsappConsent = consentFor(options.whatsappConsent, "whatsapp_consent", "WhatsApp");
  const emailConsent = consentFor(options.emailConsent, "email_consent", "Email");

  const consentDate = parseDate(get("consent_date"));
  if (consentDate === "invalid") errors.push(`Consent date "${get("consent_date")}" is not a valid past date`);

  const phone = phoneRes?.ok ? phoneRes.e164 : null;
  const whatsapp = waRes?.ok ? waRes.e164 : null;
  const email = emailRes?.ok ? emailRes : null;
  if (!errors.length && !phone && !whatsapp && !email) errors.push("Row has no email, phone, or WhatsApp number");
  if (whatsappConsent === "granted" && !whatsapp && !errors.length) errors.push("WhatsApp consent given but no valid WhatsApp number");
  if (emailConsent === "granted" && !email && !errors.length) errors.push("Email consent given but no valid email address");

  if (errors.length) return { rowNo, kind: "invalid", message: errors.join("; "), raw };

  const tagList = get("tags")
    .split(/[,;|]/)
    .map((t) => t.trim())
    .filter(Boolean);
  return {
    rowNo,
    kind: "create",
    raw,
    data: {
      first_name: first || null,
      last_name: last || null,
      full_name: [first, last].filter(Boolean).join(" ") || full || null,
      phone,
      whatsapp_number: whatsapp,
      email: email?.email ?? null,
      email_normalized: email?.normalized ?? null,
      country,
      city: get("city") || null,
      status,
      tags: [...new Set([...tagList, ...options.addTags])].map((t) => t.slice(0, 60)),
      whatsapp_consent: whatsappConsent,
      email_consent: emailConsent,
      consent_date: consentDate instanceof Date ? consentDate : null,
      consent_source: get("consent_source") || options.consentSource || null,
    },
  };
}

async function lookupExisting(plans: RowPlan[], conn: DbConn) {
  const emails = [...new Set(plans.map((p) => p.data?.email_normalized).filter(Boolean) as string[])];
  const phones = [...new Set(plans.map((p) => p.data?.whatsapp_number).filter(Boolean) as string[])];
  const byEmail = new Map<string, number>();
  const byWa = new Map<string, number>();
  for (let i = 0; i < emails.length; i += 500) {
    const chunk = emails.slice(i, i + 500);
    for (const r of await query<{ id: number; email_normalized: string }>(`SELECT id, email_normalized FROM customers WHERE email_normalized IN (${placeholders(chunk.length)})`, chunk, conn))
      byEmail.set(r.email_normalized, Number(r.id));
  }
  for (let i = 0; i < phones.length; i += 500) {
    const chunk = phones.slice(i, i + 500);
    for (const r of await query<{ id: number; whatsapp_number: string }>(`SELECT id, whatsapp_number FROM customers WHERE whatsapp_number IN (${placeholders(chunk.length)})`, chunk, conn))
      byWa.set(r.whatsapp_number, Number(r.id));
  }
  return { byEmail, byWa };
}

/**
 * Plans every row in the file: validation, in-file duplicates (first occurrence
 * wins) and matches against existing customers. Rows outside [from, to) are
 * validated for duplicate tracking but not looked up in the database.
 */
export async function planRows(
  headers: string[],
  rows: string[][],
  mapping: ColumnMapping,
  options: ImportOptions,
  range: { from: number; to: number } = { from: 0, to: Number.MAX_SAFE_INTEGER },
  conn: DbConn = pool(),
): Promise<RowPlan[]> {
  const seenEmail = new Map<string, number>();
  const seenWa = new Map<string, number>();
  const all: RowPlan[] = rows.map((cells, i) => validateRow(cells, mapping, options, headers, i + 2));
  for (const p of all) {
    if (p.kind !== "create" || !p.data) continue;
    const e = p.data.email_normalized;
    const w = p.data.whatsapp_number;
    const prior = (e && seenEmail.get(e)) || (w && seenWa.get(w));
    if (prior) {
      p.kind = "duplicate";
      p.message = `Duplicate of row ${prior} in this file`;
      continue;
    }
    if (e) seenEmail.set(e, p.rowNo);
    if (w) seenWa.set(w, p.rowNo);
  }
  const inRange = all.slice(range.from, range.to);
  const { byEmail, byWa } = await lookupExisting(inRange.filter((p) => p.kind === "create"), conn);
  for (const p of inRange) {
    if (p.kind !== "create" || !p.data) continue;
    const a = p.data.email_normalized ? byEmail.get(p.data.email_normalized) : undefined;
    const b = p.data.whatsapp_number ? byWa.get(p.data.whatsapp_number) : undefined;
    if (a && b && a !== b) {
      p.kind = "invalid";
      p.message = `Email matches customer #${a} but WhatsApp number matches customer #${b}; resolve manually`;
      continue;
    }
    const existing = a ?? b;
    if (existing) {
      p.existingId = existing;
      if (options.duplicateStrategy === "update") p.kind = "update";
      else {
        p.kind = "duplicate";
        p.message = `Matches existing customer #${existing}`;
      }
    }
  }
  return inRange;
}

export function summarize(plans: RowPlan[]) {
  const count = (k: RowPlan["kind"]) => plans.filter((p) => p.kind === k).length;
  return {
    total: plans.length,
    create: count("create"),
    update: count("update"),
    duplicate: count("duplicate"),
    invalid: count("invalid"),
    issues: plans
      .filter((p) => p.kind === "invalid" || p.kind === "duplicate")
      .slice(0, 100)
      .map((p) => ({ row: p.rowNo, type: p.kind, message: p.message ?? "" })),
  };
}

export type ImportRecord = {
  id: number;
  status: string;
  file_name: string;
  headers: string[];
  rows: string[][];
  mapping: ColumnMapping;
  options: ImportOptions | null;
  total_rows: number;
  processed_rows: number;
};

export async function loadImport(id: number, conn: DbConn = pool()): Promise<ImportRecord> {
  const r = await queryOne<Record<string, unknown>>("SELECT * FROM imports WHERE id = ?", [id], conn);
  if (!r) throw new ApiError(404, "Import not found.");
  return {
    id: Number(r.id),
    status: String(r.status),
    file_name: String(r.file_name),
    headers: parseJson<string[]>(r.headers, []),
    rows: parseJson<string[][]>(r.raw_rows, []),
    mapping: parseJson<ColumnMapping>(r.mapping, {}),
    options: r.options ? importOptionsSchema.parse(parseJson(r.options, {})) : null,
    total_rows: Number(r.total_rows),
    processed_rows: Number(r.processed_rows),
  };
}

const CHUNK = 500;

/**
 * Imports the next chunk of rows. Called repeatedly by the browser until
 * `done` is true so no single request runs long on shared hosting.
 */
export async function commitChunk(importId: number, userId: number) {
  // Claim: analyzed → importing (only once), and serialize chunks with a row lock.
  await execute("UPDATE imports SET status = 'importing' WHERE id = ? AND status = 'analyzed'", [importId]);
  return transaction(async (conn) => {
    const locked = await queryOne<{ status: string }>("SELECT status FROM imports WHERE id = ? FOR UPDATE", [importId], conn);
    if (!locked) throw new ApiError(404, "Import not found.");
    if (locked.status === "completed") return { done: true, processed: 0 };
    if (locked.status !== "importing") throw new ApiError(409, "This import must be reviewed before it can run.");
    const imp = await loadImport(importId, conn);
    if (!imp.options) throw new ApiError(409, "Import options are missing. Review the import again.");
    const from = imp.processed_rows;
    const to = Math.min(imp.rows.length, from + CHUNK);
    const plans = await planRows(imp.headers, imp.rows, imp.mapping, imp.options, { from, to }, conn);

    let created = 0,
      updated = 0,
      skipped = 0,
      invalid = 0,
      failed = 0;
    for (const p of plans) {
      if (p.kind === "invalid" || p.kind === "duplicate") {
        if (p.kind === "invalid") invalid++;
        else skipped++;
        await execute("INSERT INTO import_errors (import_id, row_no, error_type, message, row_data) VALUES (?, ?, ?, ?, ?)", [
          importId,
          p.rowNo,
          p.kind,
          (p.message ?? "").slice(0, 1000),
          JSON.stringify(p.raw),
        ], conn);
        continue;
      }
      await conn.query("SAVEPOINT row_sp");
      try {
        if (p.kind === "create") {
          await createFromRow(p, importId, imp.options, userId, conn);
          created++;
        } else {
          await updateFromRow(p, importId, imp.options, userId, conn);
          updated++;
        }
        await conn.query("RELEASE SAVEPOINT row_sp");
      } catch (err) {
        await conn.query("ROLLBACK TO SAVEPOINT row_sp");
        failed++;
        const msg = (err as { code?: string }).code === "ER_DUP_ENTRY" ? "Conflicts with an existing customer (email or WhatsApp number already used)" : (err as Error).message;
        await execute("INSERT INTO import_errors (import_id, row_no, error_type, message, row_data) VALUES (?, ?, 'failed', ?, ?)", [importId, p.rowNo, msg.slice(0, 1000), JSON.stringify(p.raw)], conn);
      }
    }
    const done = to >= imp.rows.length;
    await execute(
      `UPDATE imports SET processed_rows = ?, created_count = created_count + ?, updated_count = updated_count + ?, skipped_count = skipped_count + ?,
              invalid_count = invalid_count + ?, failed_count = failed_count + ?
              ${done ? ", status = 'completed', completed_at = UTC_TIMESTAMP(), raw_rows = NULL" : ""}
        WHERE id = ?`,
      [to, created, updated, skipped, invalid, failed, importId],
      conn,
    );
    return { done, processed: to, total: imp.rows.length };
  });
}

async function applyRowConsent(customerId: number, d: RowData, opts: ImportOptions, userId: number, importId: number, conn: DbConn) {
  for (const channel of ["whatsapp", "email"] as const) {
    const value = channel === "whatsapp" ? d.whatsapp_consent : d.email_consent;
    if (!value) continue;
    if (value === "granted") {
      const flag = await queryOne<{ out: number }>(
        `SELECT ${channel === "whatsapp" ? "whatsapp_opted_out" : "email_unsubscribed"} AS \`out\` FROM customers WHERE id = ?`,
        [customerId],
        conn,
      );
      if (Number(flag?.out) === 1) {
        await execute(
          "INSERT INTO customer_activity (customer_id, user_id, activity_type, description) VALUES (?, ?, 'consent', ?)",
          [customerId, userId, `Import #${importId} listed ${channel} consent, but the customer previously opted out — consent was NOT re-enabled.`],
          conn,
        );
        continue;
      }
    }
    await setConsent(customerId, channel, value, { source: `${d.consent_source ?? opts.consentSource} (import #${importId})`, userId, grantedAt: d.consent_date }, conn);
  }
}

async function addTags(customerId: number, tags: string[], conn: DbConn) {
  const ids = await ensureTags(tags, conn);
  for (const id of ids) await execute("INSERT IGNORE INTO customer_tags (customer_id, tag_id) VALUES (?, ?)", [customerId, id], conn);
}

async function createFromRow(p: RowPlan, importId: number, opts: ImportOptions, userId: number, conn: DbConn) {
  const d = p.data!;
  const res = await execute(
    `INSERT INTO customers (first_name, last_name, full_name, phone, whatsapp_number, email, email_normalized, country, city, status, source, import_id, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'import', ?, ?)`,
    [d.first_name, d.last_name, d.full_name, d.phone, d.whatsapp_number, d.email, d.email_normalized, d.country, d.city, d.status ?? opts.defaultStatus, importId, userId],
    conn,
  );
  const id = res.insertId;
  await addTags(id, d.tags, conn);
  await applyRowConsent(id, d, opts, userId, importId, conn);
  await execute("INSERT INTO customer_activity (customer_id, user_id, activity_type, description) VALUES (?, ?, 'import', ?)", [id, userId, `Created by import #${importId} (row ${p.rowNo})`], conn);
}

async function updateFromRow(p: RowPlan, importId: number, opts: ImportOptions, userId: number, conn: DbConn) {
  const d = p.data!;
  const id = p.existingId!;
  // Only overwrite with non-empty values so imports never blank existing data.
  await execute(
    `UPDATE customers SET
        first_name = COALESCE(?, first_name), last_name = COALESCE(?, last_name),
        full_name = COALESCE(?, full_name), phone = COALESCE(?, phone),
        whatsapp_number = COALESCE(?, whatsapp_number), email = COALESCE(?, email),
        email_normalized = COALESCE(?, email_normalized), country = COALESCE(?, country),
        city = COALESCE(?, city), status = COALESCE(?, status)
      WHERE id = ?`,
    [d.first_name, d.last_name, d.full_name, d.phone, d.whatsapp_number, d.email, d.email_normalized, d.country, d.city, d.status, id],
    conn,
  );
  await addTags(id, d.tags, conn);
  await applyRowConsent(id, d, opts, userId, importId, conn);
  await execute("INSERT INTO customer_activity (customer_id, user_id, activity_type, description) VALUES (?, ?, 'import', ?)", [id, userId, `Updated by import #${importId} (row ${p.rowNo})`], conn);
}
