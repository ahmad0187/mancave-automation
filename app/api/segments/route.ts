import { route, parseBody, ApiError } from "@/lib/api";
import { execute, isDuplicateKeyError } from "@/lib/db";
import { listSegments, segmentSchema } from "@/lib/segments";
import { audit } from "@/lib/audit";

export const GET = route("customers:view", async () => ({ segments: await listSegments() }));

export const POST = route("segments:edit", async ({ req, user, meta }) => {
  const s = await parseBody(req, segmentSchema);
  try {
    const res = await execute("INSERT INTO segments (name, description, filters, created_by) VALUES (?, ?, ?, ?)", [s.name, s.description || null, JSON.stringify(s.filters), user.id]);
    await audit({ userId: user.id, action: "segment.created", entityType: "segment", entityId: res.insertId, meta });
    return { id: res.insertId };
  } catch (err) {
    if (isDuplicateKeyError(err)) throw new ApiError(409, "A segment with this name already exists.");
    throw err;
  }
});
