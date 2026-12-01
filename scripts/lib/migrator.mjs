// Shared migration runner used by the CLI (npm run db:migrate), the start
// script, and the /setup page. Plain JavaScript so it runs without a build step.
import { migrations } from "../../migrations/index.mjs";

const LOCK_NAME = "acceltor_outreach_migrations";

export async function ensureMigrationsTable(conn) {
  await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version VARCHAR(20) NOT NULL,
    name VARCHAR(150) NOT NULL,
    applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (version)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
}

export async function migrationStatus(conn) {
  await ensureMigrationsTable(conn);
  const [rows] = await conn.query("SELECT version, applied_at FROM schema_migrations");
  const applied = new Map(rows.map((r) => [String(r.version), r.applied_at]));
  return migrations.map((m) => ({
    version: m.version,
    name: m.name,
    applied: applied.has(m.version),
    appliedAt: applied.get(m.version) ?? null,
  }));
}

/**
 * Applies pending migrations in order. Uses a MySQL named lock so two
 * processes starting at once cannot run the same migration twice.
 * @param conn a single mysql2/promise connection (not a pool)
 */
export async function runMigrations(conn, log = () => {}) {
  await conn.query("SET time_zone = '+00:00'");
  const [[lock]] = await conn.query("SELECT GET_LOCK(?, 30) AS got", [LOCK_NAME]);
  if (!lock || Number(lock.got) !== 1) {
    throw new Error("Could not acquire migration lock (another migration may be running).");
  }
  const appliedNow = [];
  try {
    const status = await migrationStatus(conn);
    for (const m of migrations) {
      if (status.find((s) => s.version === m.version)?.applied) continue;
      log(`Applying migration ${m.version}_${m.name} ...`);
      for (const sql of m.statements) {
        await conn.query(sql);
      }
      await conn.query("INSERT INTO schema_migrations (version, name) VALUES (?, ?)", [m.version, m.name]);
      appliedNow.push(`${m.version}_${m.name}`);
    }
  } finally {
    await conn.query("SELECT RELEASE_LOCK(?)", [LOCK_NAME]);
  }
  return appliedNow;
}
