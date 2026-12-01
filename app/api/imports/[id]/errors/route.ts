import { route, intParam, csvResponse } from "@/lib/api";
import { query, parseJson } from "@/lib/db";
import { toCsv } from "@/lib/utils";

export const GET = route<{ id: string }>("customers:view", async ({ params }) => {
  const id = intParam(params.id);
  const rows = await query<{ row_no: number; error_type: string; message: string; row_data: unknown }>(
    "SELECT row_no, error_type, message, row_data FROM import_errors WHERE import_id = ? ORDER BY row_no",
    [id],
  );
  const dataCols = new Set<string>();
  const parsed = rows.map((r) => {
    const d = parseJson<Record<string, string>>(r.row_data, {});
    Object.keys(d).forEach((k) => dataCols.add(k));
    return { ...r, data: d };
  });
  const cols = [...dataCols];
  const csv = toCsv(["Row", "Type", "Problem", ...cols], parsed.map((r) => [r.row_no, r.error_type, r.message, ...cols.map((c) => r.data[c] ?? "")]));
  return csvResponse(`import-${id}-errors.csv`, csv);
});
