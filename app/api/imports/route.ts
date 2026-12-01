import { route, ApiError } from "@/lib/api";
import { execute, query } from "@/lib/db";
import { parseCustomerFile, guessMapping, ImportFileError, MAX_FILE_BYTES } from "@/lib/imports/parse";
import { audit } from "@/lib/audit";

export const GET = route("customers:view", async () => {
  return { imports: await query("SELECT id, file_name, file_type, status, total_rows, created_count, updated_count, skipped_count, invalid_count, failed_count, created_at, completed_at FROM imports ORDER BY id DESC LIMIT 100") };
});

export const POST = route("imports:run", async ({ req, user, meta }) => {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > MAX_FILE_BYTES + 64 * 1024) throw new ApiError(413, "The file is larger than 10 MB. Split it into smaller files.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(400, "Choose a CSV or Excel file to upload.");
  const name = (file.name || "upload").replace(/[^\w.\- ()]/g, "_").slice(0, 200);
  if (file.size > MAX_FILE_BYTES) throw new ApiError(413, "The file is larger than 10 MB. Split it into smaller files.");
  let parsed;
  try {
    parsed = parseCustomerFile(name, Buffer.from(await file.arrayBuffer()));
  } catch (err) {
    if (err instanceof ImportFileError) throw new ApiError(422, err.message);
    throw err;
  }
  const rowsJson = JSON.stringify(parsed.rows);
  if (rowsJson.length > 12 * 1024 * 1024) throw new ApiError(413, "This file contains too much data to import at once. Remove unused columns or split it into smaller files.");
  const res = await execute(
    "INSERT INTO imports (user_id, file_name, file_type, file_size, status, headers, raw_rows, total_rows) VALUES (?, ?, ?, ?, 'uploaded', ?, ?, ?)",
    [user.id, name, parsed.fileType, file.size, JSON.stringify(parsed.headers), rowsJson, parsed.rows.length],
  );
  await audit({ userId: user.id, action: "import.uploaded", entityType: "import", entityId: res.insertId, details: { file: name, rows: parsed.rows.length }, meta });
  return { id: res.insertId, headers: parsed.headers, preview: parsed.rows.slice(0, 20), totalRows: parsed.rows.length, mapping: guessMapping(parsed.headers) };
});
