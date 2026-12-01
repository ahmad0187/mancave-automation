import Papa from "papaparse";
import * as XLSX from "xlsx";

export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_ROWS = 20_000;
export const MAX_COLUMNS = 100;
const MAX_CELL = 1000;

export type ParsedFile = { headers: string[]; rows: string[][]; fileType: "csv" | "xls" | "xlsx" };

export class ImportFileError extends Error {}

function detectType(name: string, buf: Buffer): "csv" | "xls" | "xlsx" {
  const ext = name.toLowerCase().split(".").pop();
  const isZip = buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
  const isOle = buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
  if (ext === "xlsx") {
    if (!isZip) throw new ImportFileError("This .xlsx file is not a valid Excel workbook.");
    return "xlsx";
  }
  if (ext === "xls") {
    if (!isOle && !isZip) throw new ImportFileError("This .xls file is not a valid Excel workbook. Re-save it as .xlsx or .csv.");
    return "xls";
  }
  if (ext === "csv" || ext === "txt") {
    if (isZip || isOle) throw new ImportFileError("This file looks like an Excel workbook. Rename it to .xlsx or export it as CSV.");
    if (buf.subarray(0, Math.min(buf.length, 8192)).includes(0)) throw new ImportFileError("This CSV file contains binary data and cannot be read.");
    return "csv";
  }
  throw new ImportFileError("Unsupported file type. Upload a .csv, .xls, or .xlsx file.");
}

function cleanCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  return String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, MAX_CELL);
}

function uniqueHeaders(raw: unknown[]): string[] {
  const seen = new Map<string, number>();
  return raw.map((h, i) => {
    let name = cleanCell(h) || `Column ${i + 1}`;
    const n = (seen.get(name.toLowerCase()) ?? 0) + 1;
    seen.set(name.toLowerCase(), n);
    if (n > 1) name = `${name} (${n})`;
    return name;
  });
}

function decodeText(buf: Buffer): string {
  let text = buf.toString("utf8");
  if (text.includes("�")) text = buf.toString("latin1"); // Windows-1252-ish exports
  return text.replace(/^﻿/, "");
}

export function parseCustomerFile(fileName: string, buf: Buffer): ParsedFile {
  if (!buf.length) throw new ImportFileError("The file is empty.");
  if (buf.length > MAX_FILE_BYTES) throw new ImportFileError(`The file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB. Split it into smaller files.`);
  const fileType = detectType(fileName, buf);

  let matrix: unknown[][];
  if (fileType === "csv") {
    const result = Papa.parse<string[]>(decodeText(buf), { skipEmptyLines: "greedy", delimiter: "", preview: MAX_ROWS + 2 });
    const fatal = result.errors.find((e) => e.type === "Delimiter" && result.data.length === 0);
    if (fatal) throw new ImportFileError("Could not detect the CSV column separator.");
    matrix = result.data;
  } else {
    let wb: XLSX.WorkBook;
    try {
      wb = XLSX.read(buf, {
        type: "buffer",
        cellDates: true,
        cellFormula: false,
        cellHTML: false,
        cellStyles: false,
        sheetRows: MAX_ROWS + 2,
        dense: true,
      });
    } catch {
      throw new ImportFileError("The Excel file could not be read. It may be corrupted or password-protected.");
    }
    const sheetName = wb.SheetNames[0];
    if (!sheetName) throw new ImportFileError("The workbook has no sheets.");
    matrix = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetName], { header: 1, raw: false, defval: "", blankrows: false, dateNF: "yyyy-mm-dd" });
  }

  const nonEmpty = matrix.filter((r) => Array.isArray(r) && r.some((c) => cleanCell(c) !== ""));
  if (nonEmpty.length < 2) throw new ImportFileError("The file needs a header row and at least one customer row.");
  const headerRow = nonEmpty[0];
  if (headerRow.length > MAX_COLUMNS) throw new ImportFileError(`The file has more than ${MAX_COLUMNS} columns.`);
  const headers = uniqueHeaders(headerRow);
  const body = nonEmpty.slice(1);
  if (body.length > MAX_ROWS) throw new ImportFileError(`The file has more than ${MAX_ROWS.toLocaleString()} rows. Split it into smaller files.`);
  const rows = body.map((r) => headers.map((_, i) => cleanCell(r[i])));
  return { headers, rows, fileType };
}

export const IMPORT_FIELDS = [
  { key: "first_name", label: "First name" },
  { key: "last_name", label: "Last name" },
  { key: "full_name", label: "Full name" },
  { key: "phone", label: "Phone number" },
  { key: "whatsapp_number", label: "WhatsApp number" },
  { key: "email", label: "Email address" },
  { key: "country", label: "Country" },
  { key: "city", label: "City" },
  { key: "tags", label: "Tags (comma-separated)" },
  { key: "status", label: "Customer status" },
  { key: "whatsapp_consent", label: "WhatsApp consent (yes/no)" },
  { key: "email_consent", label: "Email consent (yes/no)" },
  { key: "consent_date", label: "Consent date" },
  { key: "consent_source", label: "Consent source" },
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number]["key"];
export type ColumnMapping = Partial<Record<ImportField, number>>;

const GUESSES: Record<ImportField, RegExp> = {
  first_name: /^(first|given|fore)[\s_-]*name$|^fname$|^first$/i,
  last_name: /^(last|sur|family)[\s_-]*name$|^lname$|^surname$|^last$/i,
  full_name: /^(full[\s_-]*)?name$|^customer[\s_-]*name$|^contact[\s_-]*name$|^client$/i,
  phone: /^(phone|mobile|cell|contact)([\s_-]*(no|number|#))?$|^tel(ephone)?$/i,
  whatsapp_number: /whats\s*app|^wa([\s_-]*number)?$/i,
  email: /^e?-?mail([\s_-]*address)?$/i,
  country: /^country([\s_-]*code)?$/i,
  city: /^(city|town)$/i,
  tags: /^(tags?|labels?|groups?)$/i,
  status: /^(status|customer[\s_-]*status)$/i,
  whatsapp_consent: /whats\s*app.*(consent|opt|permission)|^wa[\s_-]*consent$/i,
  email_consent: /e?-?mail.*(consent|opt|permission|subscri)/i,
  consent_date: /consent.*date|opt[\s_-]*in.*date|date.*consent/i,
  consent_source: /consent.*source|source.*consent/i,
};

export function guessMapping(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const used = new Set<number>();
  // Consent columns first so "WhatsApp consent" is not taken as the WhatsApp number.
  const order: ImportField[] = ["whatsapp_consent", "email_consent", "consent_date", "consent_source", "first_name", "last_name", "full_name", "whatsapp_number", "phone", "email", "country", "city", "tags", "status"];
  for (const field of order) {
    const idx = headers.findIndex((h, i) => !used.has(i) && GUESSES[field].test(h.trim()));
    if (idx >= 0) {
      mapping[field] = idx;
      used.add(idx);
    }
  }
  return mapping;
}
