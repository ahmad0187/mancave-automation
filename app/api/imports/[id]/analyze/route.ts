import { z } from "zod";
import { route, parseBody, intParam, ApiError } from "@/lib/api";
import { execute } from "@/lib/db";
import { importOptionsSchema, loadImport, mappingSchema, planRows, summarize } from "@/lib/imports/process";

const schema = z.object({ mapping: mappingSchema, options: importOptionsSchema });

/** Validates every row with the chosen mapping and returns the pre-import summary. */
export const POST = route<{ id: string }>("imports:run", async ({ req, params }) => {
  const id = intParam(params.id);
  const { mapping, options } = await parseBody(req, schema);
  const imp = await loadImport(id);
  if (!["uploaded", "analyzed"].includes(imp.status)) throw new ApiError(409, "This import has already run.");
  const plans = await planRows(imp.headers, imp.rows, mapping, options);
  await execute("UPDATE imports SET status = 'analyzed', mapping = ?, options = ? WHERE id = ? AND status IN ('uploaded','analyzed')", [
    JSON.stringify(mapping),
    JSON.stringify(options),
    id,
  ]);
  return summarize(plans);
});
