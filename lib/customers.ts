import "server-only";
import { z } from "zod";
import { execute, query, queryOne, transaction, placeholders, isDuplicateKeyError, type DbConn, pool } from "./db";
import { normalizeCountry, normalizeEmail, normalizePhone } from "./phone";
import { setConsent, type ConsentStatus } from "./consent";
import { customerActivity } from "./audit";
import { buildCustomerWhere, CUSTOMER_STATUSES, type SegmentFilters } from "./segments";
import { config } from "./env";
import { ApiError } from "./api";

const consentStatus = z.enum(["granted", "revoked", "unknown"]);

export const customerInputSchema = z
  .object({
    first_name: z.string().trim().max(100).default(""),
    last_name: z.string().trim().max(100).default(""),
    phone: z.string().trim().max(40).default(""),
    whatsapp_number: z.string().trim().max(40).default(""),
    whatsapp_same_as_phone: z.boolean().default(true),
    email: z.string().trim().max(254).default(""),
    country: z.string().trim().max(60).default(""),
    city: z.string().trim().max(120).default(""),
    status: z.enum(CUSTOMER_STATUSES).default("active"),
    tags: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
    whatsapp_consent: consentStatus.default("unknown"),
    email_consent: consentStatus.default("unknown"),
    consent_source: z.string().trim().max(255).default(""),
    consent_evidence: z.string().trim().max(1000).default(""),
  })
  .superRefine((v, ctx) => {
    if (!v.first_name && !v.last_name && !v.email && !v.phone && !v.whatsapp_number) {
      ctx.addIssue({ code: "custom", path: ["first_name"], message: "Enter at least a name, phone number, or email." });
    }
  });

export type CustomerInput = z.infer<typeof customerInputSchema>;

type Normalized = {
  first_name: string | null;
  last_name: string | null;
  full_name: string | null;
  phone: string | null;
  whatsapp_number: string | null;
  email: string | null;
  email_normalized: string | null;
  country: string | null;
  city: string | null;
};

export function normalizeCustomer(input: CustomerInput): { data: Normalized; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const country = input.country ? normalizeCountry(input.country) : null;
  if (input.country && !country) errors.country = `Unknown country "${input.country}". Use a country name or 2-letter code.`;
  const fallbackCountry = country ?? config.defaultCountry() ?? null;

  const phone = normalizePhone(input.phone, fallbackCountry);
  if (phone && !phone.ok) errors.phone = phone.error;
  const waRaw = input.whatsapp_same_as_phone ? input.phone : input.whatsapp_number;
  const wa = normalizePhone(waRaw, fallbackCountry);
  if (wa && !wa.ok) errors[input.whatsapp_same_as_phone ? "phone" : "whatsapp_number"] = wa.error;

  const email = normalizeEmail(input.email);
  if (email && !email.ok) errors.email = email.error;

  if (input.whatsapp_consent === "granted" && !(wa && wa.ok)) errors.whatsapp_consent = "WhatsApp consent needs a valid WhatsApp number.";
  if (input.email_consent === "granted" && !(email && email.ok)) errors.email_consent = "Email consent needs a valid email address.";
  if ((input.whatsapp_consent === "granted" || input.email_consent === "granted") && !input.consent_source) {
    errors.consent_source = "Record where consent came from (e.g. in-store signup form, website checkbox).";
  }

  const first = input.first_name || null;
  const last = input.last_name || null;
  return {
    errors,
    data: {
      first_name: first,
      last_name: last,
      full_name: [first, last].filter(Boolean).join(" ") || null,
      phone: phone?.ok ? phone.e164 : null,
      whatsapp_number: wa?.ok ? wa.e164 : null,
      email: email?.ok ? email.email : null,
      email_normalized: email?.ok ? email.normalized : null,
      country,
      city: input.city || null,
    },
  };
}

export async function ensureTags(names: string[], conn: DbConn = pool()): Promise<number[]> {
  const clean = [...new Set(names.map((n) => n.trim()).filter(Boolean).map((n) => n.slice(0, 60)))];
  if (!clean.length) return [];
  for (const n of clean) await execute("INSERT IGNORE INTO tags (name) VALUES (?)", [n], conn);
  const rows = await query<{ id: number }>(`SELECT id FROM tags WHERE name IN (${placeholders(clean.length)})`, clean, conn);
  return rows.map((r) => Number(r.id));
}

export async function setCustomerTags(customerId: number, names: string[], conn: DbConn, opts: { replace: boolean }) {
  const ids = await ensureTags(names, conn);
  if (opts.replace) {
    if (ids.length) await execute(`DELETE FROM customer_tags WHERE customer_id = ? AND tag_id NOT IN (${placeholders(ids.length)})`, [customerId, ...ids], conn);
    else await execute("DELETE FROM customer_tags WHERE customer_id = ?", [customerId], conn);
  }
  for (const id of ids) await execute("INSERT IGNORE INTO customer_tags (customer_id, tag_id) VALUES (?, ?)", [customerId, id], conn);
}

async function duplicateMessage(d: Normalized, excludeId: number | null, conn: DbConn): Promise<string | null> {
  const conds: string[] = [];
  const params: (string | number)[] = [];
  if (d.email_normalized) {
    conds.push("email_normalized = ?");
    params.push(d.email_normalized);
  }
  if (d.whatsapp_number) {
    conds.push("whatsapp_number = ?");
    params.push(d.whatsapp_number);
  }
  if (!conds.length) return null;
  const row = await queryOne<{ id: number; full_name: string | null }>(
    `SELECT id, full_name FROM customers WHERE (${conds.join(" OR ")})${excludeId ? " AND id <> ?" : ""} LIMIT 1`,
    excludeId ? [...params, excludeId] : params,
    conn,
  );
  return row ? `Another customer (#${row.id}${row.full_name ? ` ${row.full_name}` : ""}) already uses this email or WhatsApp number.` : null;
}

export async function createCustomer(input: CustomerInput, userId: number): Promise<number> {
  const { data, errors } = normalizeCustomer(input);
  if (Object.keys(errors).length) throw new ApiError(422, "Please fix the highlighted fields.", errors);
  return transaction(async (conn) => {
    const dup = await duplicateMessage(data, null, conn);
    if (dup) throw new ApiError(409, dup);
    let id: number;
    try {
      const res = await execute(
        `INSERT INTO customers (first_name, last_name, full_name, phone, whatsapp_number, email, email_normalized, country, city, status, source, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual', ?)`,
        [data.first_name, data.last_name, data.full_name, data.phone, data.whatsapp_number, data.email, data.email_normalized, data.country, data.city, input.status, userId],
        conn,
      );
      id = res.insertId;
    } catch (err) {
      if (isDuplicateKeyError(err)) throw new ApiError(409, "A customer with this email or WhatsApp number already exists.");
      throw err;
    }
    await setCustomerTags(id, input.tags, conn, { replace: true });
    await applyConsentInput(id, input, userId, conn);
    await customerActivity(id, "created", "Customer added manually", { userId }, conn);
    return id;
  });
}

async function applyConsentInput(id: number, input: CustomerInput, userId: number, conn: DbConn) {
  for (const channel of ["whatsapp", "email"] as const) {
    const status = (channel === "whatsapp" ? input.whatsapp_consent : input.email_consent) as ConsentStatus;
    const current = await queryOne<{ status: ConsentStatus }>(
      "SELECT status FROM customer_consents WHERE customer_id = ? AND channel = ?",
      [id, channel],
      conn,
    );
    if ((current?.status ?? "unknown") === status) continue;
    if (status === "granted") {
      const blocked = await queryOne<{ x: number }>(
        channel === "whatsapp"
          ? "SELECT 1 AS x FROM customers WHERE id = ? AND whatsapp_opted_out = 1"
          : "SELECT 1 AS x FROM customers WHERE id = ? AND email_unsubscribed = 1",
        [id],
        conn,
      );
      if (blocked) {
        throw new ApiError(
          409,
          `This customer opted out of ${channel === "whatsapp" ? "WhatsApp" : "email"}. Use "Record new consent" on the customer page to re-enable it with evidence.`,
        );
      }
    }
    await setConsent(id, channel, status, { source: input.consent_source || "Edited by administrator", evidence: input.consent_evidence || null, userId }, conn);
  }
}

export async function updateCustomer(id: number, input: CustomerInput, userId: number): Promise<void> {
  const { data, errors } = normalizeCustomer(input);
  if (Object.keys(errors).length) throw new ApiError(422, "Please fix the highlighted fields.", errors);
  await transaction(async (conn) => {
    const existing = await queryOne<{ id: number }>("SELECT id FROM customers WHERE id = ? FOR UPDATE", [id], conn);
    if (!existing) throw new ApiError(404, "Customer not found.");
    const dup = await duplicateMessage(data, id, conn);
    if (dup) throw new ApiError(409, dup);
    await execute(
      `UPDATE customers SET first_name = ?, last_name = ?, full_name = ?, phone = ?, whatsapp_number = ?, email = ?, email_normalized = ?,
              country = ?, city = ?, status = ? WHERE id = ?`,
      [data.first_name, data.last_name, data.full_name, data.phone, data.whatsapp_number, data.email, data.email_normalized, data.country, data.city, input.status, id],
      conn,
    );
    await setCustomerTags(id, input.tags, conn, { replace: true });
    await applyConsentInput(id, input, userId, conn);
    await customerActivity(id, "updated", "Customer details updated", { userId }, conn);
  });
}

export type CustomerListRow = {
  id: number;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  whatsapp_number: string | null;
  country: string | null;
  city: string | null;
  status: string;
  whatsapp_consent: string | null;
  email_consent: string | null;
  whatsapp_opted_out: number;
  email_unsubscribed: number;
  tags: string | null;
  created_at: Date;
};

const SORTS: Record<string, string> = {
  newest: "c.created_at DESC, c.id DESC",
  oldest: "c.created_at ASC, c.id ASC",
  name: "c.full_name IS NULL, c.full_name ASC, c.id ASC",
  name_desc: "c.full_name DESC, c.id DESC",
  city: "c.city IS NULL, c.city ASC, c.id ASC",
  updated: "c.updated_at DESC, c.id DESC",
};

export async function listCustomers(filters: SegmentFilters, opts: { sort?: string; page?: number; pageSize?: number }) {
  const { where, params } = buildCustomerWhere(filters);
  const pageSize = Math.min(100, Math.max(10, opts.pageSize ?? 25));
  const page = Math.max(1, opts.page ?? 1);
  const order = SORTS[opts.sort ?? "newest"] ?? SORTS.newest;
  const totalRow = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM customers c WHERE ${where}`, params);
  const rows = await query<CustomerListRow>(
    `SELECT c.id, c.full_name, c.email, c.phone, c.whatsapp_number, c.country, c.city, c.status, c.created_at,
            c.whatsapp_opted_out, c.email_unsubscribed,
            (SELECT status FROM customer_consents WHERE customer_id = c.id AND channel = 'whatsapp') AS whatsapp_consent,
            (SELECT status FROM customer_consents WHERE customer_id = c.id AND channel = 'email') AS email_consent,
            (SELECT GROUP_CONCAT(t.name ORDER BY t.name SEPARATOR '||') FROM customer_tags ct JOIN tags t ON t.id = ct.tag_id WHERE ct.customer_id = c.id) AS tags
       FROM customers c WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, (page - 1) * pageSize],
  );
  const total = Number(totalRow?.n ?? 0);
  return { rows, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getCustomer(id: number) {
  const c = await queryOne<Record<string, unknown> & { id: number }>(
    `SELECT c.*, i.file_name AS import_file_name FROM customers c LEFT JOIN imports i ON i.id = c.import_id WHERE c.id = ?`,
    [id],
  );
  if (!c) return null;
  const consents = await query<{ channel: string; status: string; source: string | null; evidence: string | null; granted_at: Date | null; revoked_at: Date | null; updated_at: Date }>(
    "SELECT channel, status, source, evidence, granted_at, revoked_at, updated_at FROM customer_consents WHERE customer_id = ?",
    [id],
  );
  const tags = await query<{ id: number; name: string }>(
    "SELECT t.id, t.name FROM customer_tags ct JOIN tags t ON t.id = ct.tag_id WHERE ct.customer_id = ? ORDER BY t.name",
    [id],
  );
  return { customer: c, consents, tags };
}

export async function deleteCustomer(id: number): Promise<void> {
  const res = await execute("DELETE FROM customers WHERE id = ?", [id]);
  if (!res.affectedRows) throw new ApiError(404, "Customer not found.");
}
