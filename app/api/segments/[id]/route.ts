import { route, parseBody, intParam, ApiError } from "@/lib/api";
import { execute, isDuplicateKeyError, queryOne } from "@/lib/db";
import { segmentSchema } from "@/lib/segments";
import { audit } from "@/lib/audit";

type P = { id: string };

export const PUT = route<P>("segments:edit", async ({ req, params, user, meta }) => {
  const id = intParam(params.id);
  const s = await parseBody(req, segmentSchema);
  try {
    const r = await execute("UPDATE segments SET name = ?, description = ?, filters = ? WHERE id = ?", [s.name, s.description || null, JSON.stringify(s.filters), id]);
    if (!r.affectedRows) throw new ApiError(404, "Segment not found.");
  } catch (err) {
    if (isDuplicateKeyError(err)) throw new ApiError(409, "A segment with this name already exists.");
    throw err;
  }
  await audit({ userId: user.id, action: "segment.updated", entityType: "segment", entityId: id, meta });
  return { ok: true };
});

export const DELETE = route<P>("segments:edit", async ({ params, user, meta }) => {
  const id = intParam(params.id);
  const inUse = await queryOne("SELECT id FROM campaigns WHERE segment_id = ? AND status IN ('draft','scheduled','queued','running','paused') LIMIT 1", [id]);
  if (inUse) throw new ApiError(409, "This segment is used by an active or draft campaign.");
  await execute("DELETE FROM segments WHERE id = ?", [id]);
  await audit({ userId: user.id, action: "segment.deleted", entityType: "segment", entityId: id, meta });
  return { ok: true };
});
