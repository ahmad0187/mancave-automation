#!/usr/bin/env node
// Usage: npm run db:migrate          → apply pending migrations
//        npm run db:status           → show migration status
// With --on-start (used by `npm start`), failures are logged but do not stop
// the web server, so the app can show a helpful setup screen instead.
import mysql from "mysql2/promise";
import { loadEnv, dbConfigFromEnv } from "./lib/env.mjs";
import { runMigrations, migrationStatus } from "./lib/migrator.mjs";

loadEnv();
const onStart = process.argv.includes("--on-start");
const statusOnly = process.argv.includes("--status");

const db = dbConfigFromEnv();
if (!db.ok) {
  const msg = `[migrate] Database not configured. Missing: ${db.missing.join(", ")}`;
  console.error(msg);
  process.exit(onStart ? 0 : 1);
}

let conn;
try {
  conn = await mysql.createConnection(db.config);
  if (statusOnly) {
    for (const s of await migrationStatus(conn)) {
      console.log(`${s.applied ? "✔" : "…"} ${s.version}_${s.name}${s.applied ? `  (applied ${new Date(s.appliedAt).toISOString()})` : "  (pending)"}`);
    }
  } else {
    const applied = await runMigrations(conn, (m) => console.log(`[migrate] ${m}`));
    console.log(applied.length ? `[migrate] Applied ${applied.length} migration(s).` : "[migrate] Database is up to date.");
  }
} catch (err) {
  console.error(`[migrate] Failed: ${err.message}`);
  if (!onStart) process.exitCode = 1;
} finally {
  if (conn) await conn.end().catch(() => {});
}
