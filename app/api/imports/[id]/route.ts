import { route, intParam, ApiError } from "@/lib/api";
import { execute } from "@/lib/db";
import { loadImport } from "@/lib/imports/process";
import { guessMapping } from "@/lib/imports/parse";
import { audit } from "@/lib/audit";

type P = { id: string };

export const GET = route<P>("imports:run", async ({ params }) => {
  const imp = await loadImport(intParam(params.id));
  return {
    id: imp.id,
    status: imp.status,
    fileName: imp.file_name,
    headers: imp.headers,
    preview: imp.rows.slice(0, 20),
    totalRows: imp.total_rows,
    mapping: Object.keys(imp.mapping).length ? imp.mapping : guessMapping(imp.headers),
    options: imp.options,
  };
});

/** Cancels an import that has not run yet and discards the uploaded rows. */
export const DELETE = route<P>("imports:run", async ({ params, user, meta }) => {
  const id = intParam(params.id);
  const r = await execute("UPDATE imports SET status = 'cancelled', raw_rows = NULL WHERE id = ? AND status IN ('uploaded','analyzed')", [id]);
  if (!r.affectedRows) throw new ApiError(409, "This import can no longer be cancelled.");
  await audit({ userId: user.id, action: "import.cancelled", entityType: "import", entityId: id, meta });
  return { ok: true };
});
