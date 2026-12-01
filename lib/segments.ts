import "server-only";
import { z } from "zod";
import { query, queryOne, parseJson, placeholders, type Param } from "./db";
import { eligibilityConditions, type Channel } from "./consent";

export const CUSTOMER_STATUSES = ["lead", "active", "inactive", "vip", "do_not_contact"] as const;

const RULE_FIELDS = ["first_name", "last_name", "full_name", "email", "phone", "whatsapp_number", "city", "country"] as const;
const RULE_OPS = ["contains", "not_contains", "equals", "not_equals", "starts_with", "is_empty", "is_not_empty"] as const;

const triState = z.enum(["any", "granted", "not_granted"]).default("any");
const yesNo = z.enum(["any", "yes", "no"]).default("any");

export const segmentFiltersSchema = z.object({
  search: z.string().max(200).optional().default(""),
  tagIds: z.array(z.number().int().positive()).max(100).default([]),
  tagMode: z.enum(["any", "all"]).default("any"),
  excludeTagIds: z.array(z.number().int().positive()).max(100).default([]),
  countries: z.array(z.string().length(2)).max(250).default([]),
  cities: z.array(z.string().min(1).max(120)).max(200).default([]),
  statuses: z.array(z.enum(CUSTOMER_STATUSES)).default([]),
  whatsappConsent: triState,
  emailConsent: triState,
  hasEmail: yesNo,
  hasWhatsapp: yesNo,
  importIds: z.array(z.number().int().positive()).max(100).default([]),
  sources: z.array(z.enum(["manual", "import"])).default([]),
  createdFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  createdTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal("")),
  rules: z
    .array(z.object({ field: z.enum(RULE_FIELDS), op: z.enum(RULE_OPS), value: z.string().max(200).optional().default("") }))
    .max(20)
    .default([]),
});

export type SegmentFilters = z.infer<typeof segmentFiltersSchema>;

export const segmentSchema = z.object({
  name: z.string().trim().min(1, "Name the segment.").max(150),
  description: z.string().trim().max(500).default(""),
  filters: segmentFiltersSchema,
});
export const emptyFilters = (): SegmentFilters => segmentFiltersSchema.parse({});

const like = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/** Translates filters into a parameterised WHERE clause over customers alias `c`. */
export function buildCustomerWhere(f: SegmentFilters): { where: string; params: Param[] } {
  const cond: string[] = ["1=1"];
  const params: Param[] = [];

  const search = f.search?.trim();
  if (search) {
    const s = `%${like(search)}%`;
    cond.push("(c.full_name LIKE ? OR c.email LIKE ? OR c.phone LIKE ? OR c.whatsapp_number LIKE ? OR c.city LIKE ?)");
    params.push(s, s, s, s, s);
  }
  if (f.tagIds.length) {
    if (f.tagMode === "all") {
      cond.push(
        `(SELECT COUNT(DISTINCT ct.tag_id) FROM customer_tags ct WHERE ct.customer_id = c.id AND ct.tag_id IN (${placeholders(f.tagIds.length)})) = ?`,
      );
      params.push(...f.tagIds, f.tagIds.length);
    } else {
      cond.push(`EXISTS (SELECT 1 FROM customer_tags ct WHERE ct.customer_id = c.id AND ct.tag_id IN (${placeholders(f.tagIds.length)}))`);
      params.push(...f.tagIds);
    }
  }
  if (f.excludeTagIds.length) {
    cond.push(`NOT EXISTS (SELECT 1 FROM customer_tags ct WHERE ct.customer_id = c.id AND ct.tag_id IN (${placeholders(f.excludeTagIds.length)}))`);
    params.push(...f.excludeTagIds);
  }
  if (f.countries.length) {
    cond.push(`c.country IN (${placeholders(f.countries.length)})`);
    params.push(...f.countries.map((x) => x.toUpperCase()));
  }
  if (f.cities.length) {
    cond.push(`LOWER(c.city) IN (${placeholders(f.cities.length)})`);
    params.push(...f.cities.map((x) => x.trim().toLowerCase()));
  }
  if (f.statuses.length) {
    cond.push(`c.status IN (${placeholders(f.statuses.length)})`);
    params.push(...f.statuses);
  }
  for (const [key, channel] of [
    ["whatsappConsent", "whatsapp"],
    ["emailConsent", "email"],
  ] as const) {
    const v = f[key];
    if (v === "any") continue;
    const exists = `EXISTS (SELECT 1 FROM customer_consents cc WHERE cc.customer_id = c.id AND cc.channel = '${channel}' AND cc.status = 'granted')`;
    cond.push(v === "granted" ? exists : `NOT ${exists}`);
  }
  if (f.hasEmail !== "any") cond.push(f.hasEmail === "yes" ? "c.email IS NOT NULL" : "c.email IS NULL");
  if (f.hasWhatsapp !== "any") cond.push(f.hasWhatsapp === "yes" ? "c.whatsapp_number IS NOT NULL" : "c.whatsapp_number IS NULL");
  if (f.importIds.length) {
    cond.push(`c.import_id IN (${placeholders(f.importIds.length)})`);
    params.push(...f.importIds);
  }
  if (f.sources.length) {
    cond.push(`c.source IN (${placeholders(f.sources.length)})`);
    params.push(...f.sources);
  }
  if (f.createdFrom) {
    cond.push("c.created_at >= ?");
    params.push(`${f.createdFrom} 00:00:00`);
  }
  if (f.createdTo) {
    cond.push("c.created_at < DATE_ADD(?, INTERVAL 1 DAY)");
    params.push(`${f.createdTo} 00:00:00`);
  }
  for (const r of f.rules) {
    const col = `c.${r.field}`; // field is from a fixed whitelist
    const v = (r.value ?? "").trim();
    switch (r.op) {
      case "contains":
        cond.push(`${col} LIKE ?`);
        params.push(`%${like(v)}%`);
        break;
      case "not_contains":
        cond.push(`(${col} IS NULL OR ${col} NOT LIKE ?)`);
        params.push(`%${like(v)}%`);
        break;
      case "equals":
        cond.push(`LOWER(${col}) = ?`);
        params.push(v.toLowerCase());
        break;
      case "not_equals":
        cond.push(`(${col} IS NULL OR LOWER(${col}) <> ?)`);
        params.push(v.toLowerCase());
        break;
      case "starts_with":
        cond.push(`${col} LIKE ?`);
        params.push(`${like(v)}%`);
        break;
      case "is_empty":
        cond.push(`(${col} IS NULL OR ${col} = '')`);
        break;
      case "is_not_empty":
        cond.push(`(${col} IS NOT NULL AND ${col} <> '')`);
        break;
    }
  }
  return { where: cond.join(" AND "), params };
}

export async function countSegment(f: SegmentFilters, channel?: Channel) {
  const { where, params } = buildCustomerWhere(f);
  const row = await queryOne<{ total: number; wa: number; em: number }>(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN ${eligibilityConditions("whatsapp")} THEN 1 ELSE 0 END) AS wa,
            SUM(CASE WHEN ${eligibilityConditions("email")} THEN 1 ELSE 0 END) AS em
       FROM customers c WHERE ${where}`,
    params,
  );
  const total = Number(row?.total ?? 0);
  const wa = Number(row?.wa ?? 0);
  const em = Number(row?.em ?? 0);
  return {
    total,
    whatsappEligible: wa,
    emailEligible: em,
    eligible: channel === "whatsapp" ? wa : channel === "email" ? em : undefined,
  };
}

export type SegmentRow = {
  id: number;
  name: string;
  description: string | null;
  filters: SegmentFilters;
  created_at: Date;
  updated_at: Date;
};

export async function getSegment(id: number): Promise<SegmentRow | null> {
  const row = await queryOne<SegmentRow & { filters: unknown }>("SELECT * FROM segments WHERE id = ?", [id]);
  if (!row) return null;
  return { ...row, filters: segmentFiltersSchema.parse(parseJson(row.filters, {})) };
}

export async function listSegments(): Promise<SegmentRow[]> {
  const rows = await query<SegmentRow & { filters: unknown }>("SELECT * FROM segments ORDER BY name");
  return rows.map((r) => ({ ...r, filters: segmentFiltersSchema.parse(parseJson(r.filters, {})) }));
}

/** Human-readable summary of filters for list views. */
export function describeFilters(f: SegmentFilters, tagNames: Map<number, string>): string[] {
  const out: string[] = [];
  if (f.search) out.push(`Search “${f.search}”`);
  if (f.tagIds.length) out.push(`Tags (${f.tagMode}): ${f.tagIds.map((t) => tagNames.get(t) ?? `#${t}`).join(", ")}`);
  if (f.excludeTagIds.length) out.push(`Excluding tags: ${f.excludeTagIds.map((t) => tagNames.get(t) ?? `#${t}`).join(", ")}`);
  if (f.countries.length) out.push(`Country: ${f.countries.join(", ")}`);
  if (f.cities.length) out.push(`City: ${f.cities.join(", ")}`);
  if (f.statuses.length) out.push(`Status: ${f.statuses.join(", ")}`);
  if (f.whatsappConsent !== "any") out.push(`WhatsApp consent: ${f.whatsappConsent.replace("_", " ")}`);
  if (f.emailConsent !== "any") out.push(`Email consent: ${f.emailConsent.replace("_", " ")}`);
  if (f.hasEmail !== "any") out.push(`Has email: ${f.hasEmail}`);
  if (f.hasWhatsapp !== "any") out.push(`Has WhatsApp: ${f.hasWhatsapp}`);
  if (f.importIds.length) out.push(`Import #${f.importIds.join(", #")}`);
  if (f.sources.length) out.push(`Source: ${f.sources.join(", ")}`);
  if (f.createdFrom || f.createdTo) out.push(`Added ${f.createdFrom || "…"} → ${f.createdTo || "…"}`);
  for (const r of f.rules) out.push(`${r.field.replace("_", " ")} ${r.op.replace(/_/g, " ")}${r.value ? ` “${r.value}”` : ""}`);
  return out.length ? out : ["All customers"];
}

/** Customer list URL parameters → filters. */
export function filtersFromSearch(sp: Record<string, string | undefined>) {
  return segmentFiltersSchema.parse({
    search: sp.q ?? "",
    statuses: sp.status && (CUSTOMER_STATUSES as readonly string[]).includes(sp.status) ? [sp.status] : [],
    whatsappConsent: ["granted", "not_granted"].includes(sp.wa ?? "") ? sp.wa : "any",
    emailConsent: ["granted", "not_granted"].includes(sp.em ?? "") ? sp.em : "any",
    tagIds: sp.tag && Number(sp.tag) > 0 ? [Number(sp.tag)] : [],
    countries: sp.country && /^[A-Z]{2}$/.test(sp.country) ? [sp.country] : [],
    cities: sp.city ? [sp.city] : [],
    importIds: sp.import && Number(sp.import) > 0 ? [Number(sp.import)] : [],
  });
}

