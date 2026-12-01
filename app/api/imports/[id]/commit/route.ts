import { route, intParam } from "@/lib/api";
import { commitChunk } from "@/lib/imports/process";
import { queryOne } from "@/lib/db";
import { audit } from "@/lib/audit";

/** Imports the next chunk. The browser calls this repeatedly until done. */
export const POST = route<{ id: string }>("imports:run", async ({ params, user, meta }) => {
  const id = intParam(params.id);
  const result = await commitChunk(id, user.id);
  if (result.done) {
    const r = await queryOne<Record<string, number>>("SELECT total_rows, created_count, updated_count, skipped_count, invalid_count, failed_count FROM imports WHERE id = ?", [id]);
    if (result.processed) await audit({ userId: user.id, action: "import.completed", entityType: "import", entityId: id, details: r ?? {}, meta });
    return { ...result, results: r };
  }
  return result;
});
