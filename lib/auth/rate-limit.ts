import "server-only";
import { execute, queryOne } from "../db";

/**
 * Fixed-window rate limiter stored in MySQL (no Redis on shared hosting).
 * Returns whether the action is allowed and how many seconds until reset.
 */
export async function hitRateLimit(
  bucket: string,
  limit: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; retryAfter: number }> {
  const key = bucket.slice(0, 191);
  await execute(
    `INSERT INTO rate_limits (bucket, hits, window_start) VALUES (?, 1, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE
       hits = IF(window_start < UTC_TIMESTAMP() - INTERVAL ? SECOND, 1, hits + 1),
       window_start = IF(window_start < UTC_TIMESTAMP() - INTERVAL ? SECOND, UTC_TIMESTAMP(), window_start)`,
    [key, windowSeconds, windowSeconds],
  );
  const row = await queryOne<{ hits: number; age: number }>(
    "SELECT hits, TIMESTAMPDIFF(SECOND, window_start, UTC_TIMESTAMP()) AS age FROM rate_limits WHERE bucket = ?",
    [key],
  );
  const hits = Number(row?.hits ?? 0);
  const retryAfter = Math.max(1, windowSeconds - Number(row?.age ?? 0));
  return { allowed: hits <= limit, retryAfter };
}

export async function clearRateLimit(bucket: string): Promise<void> {
  await execute("DELETE FROM rate_limits WHERE bucket = ?", [bucket.slice(0, 191)]);
}

export async function pruneRateLimits(): Promise<void> {
  await execute("DELETE FROM rate_limits WHERE window_start < UTC_TIMESTAMP() - INTERVAL 1 DAY");
}
