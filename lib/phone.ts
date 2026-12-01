import { parsePhoneNumberFromString, getCountries, type CountryCode } from "libphonenumber-js/max";

const COUNTRY_CODES = new Set<string>(getCountries());
let nameMap: Map<string, string> | null = null;

function countryNameMap(): Map<string, string> {
  if (nameMap) return nameMap;
  const map = new Map<string, string>();
  const dn = new Intl.DisplayNames(["en"], { type: "region" });
  for (const code of getCountries()) {
    const n = dn.of(code);
    if (n) map.set(n.toLowerCase(), code);
  }
  const aliases: Record<string, string> = {
    usa: "US", "united states of america": "US", america: "US", uk: "GB", "great britain": "GB", england: "GB",
    scotland: "GB", wales: "GB", uae: "AE", "u.a.e": "AE", emirates: "AE", ksa: "SA", "saudi": "SA",
    "south korea": "KR", korea: "KR", russia: "RU", "czech republic": "CZ", turkey: "TR", "türkiye": "TR",
    holland: "NL", "ivory coast": "CI", pak: "PK",
  };
  for (const [k, v] of Object.entries(aliases)) map.set(k, v);
  nameMap = map;
  return map;
}

/** Accepts an ISO code ("PK"), ISO3-ish/common alias, or English country name. */
export function normalizeCountry(input: string | null | undefined): string | null {
  if (!input) return null;
  const v = input.trim();
  if (!v) return null;
  const upper = v.toUpperCase();
  if (upper.length === 2 && COUNTRY_CODES.has(upper)) return upper;
  return countryNameMap().get(v.toLowerCase().replace(/\s+/g, " ")) ?? null;
}

export function countryName(code: string | null | undefined): string {
  if (!code) return "";
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function countryOptions(): { code: string; name: string }[] {
  const dn = new Intl.DisplayNames(["en"], { type: "region" });
  return getCountries()
    .map((code) => ({ code, name: dn.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type PhoneResult = { ok: true; e164: string } | { ok: false; error: string };

/**
 * Normalizes to E.164. Numbers that start with "+" or "00" parse on their own;
 * national numbers need a country (from the row, or the import default).
 */
export function normalizePhone(raw: string | null | undefined, country?: string | null): PhoneResult | null {
  if (raw === null || raw === undefined) return null;
  let v = String(raw).trim();
  if (!v) return null;
  v = v.replace(/[^\d+]/g, "");
  if (v.startsWith("00")) v = "+" + v.slice(2);
  if (!v.replace("+", "")) return { ok: false, error: `"${raw}" is not a phone number` };
  const cc = country && COUNTRY_CODES.has(country) ? (country as CountryCode) : undefined;
  if (!v.startsWith("+") && !cc) {
    return { ok: false, error: `"${raw}" has no country code and no country was provided` };
  }
  const parsed = parsePhoneNumberFromString(v, cc);
  if (!parsed || !parsed.isValid()) return { ok: false, error: `"${raw}" is not a valid phone number${cc ? ` for ${cc}` : ""}` };
  return { ok: true, e164: parsed.number };
}

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function normalizeEmail(raw: string | null | undefined): { ok: true; email: string; normalized: string } | { ok: false; error: string } | null {
  if (raw === null || raw === undefined) return null;
  const v = String(raw).trim();
  if (!v) return null;
  if (v.length > 254 || !EMAIL_RE.test(v) || !/\.[A-Za-z]{2,}$/.test(v)) return { ok: false, error: `"${v}" is not a valid email address` };
  return { ok: true, email: v, normalized: v.toLowerCase() };
}
