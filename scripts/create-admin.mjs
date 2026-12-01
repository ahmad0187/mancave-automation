#!/usr/bin/env node
// Creates (or resets the password of) an administrator from the command line.
// Usage: npm run admin:create -- --email you@example.com --name "Your Name"
// The password is read interactively (not echoed) or from ADMIN_PASSWORD.
import mysql from "mysql2/promise";
import bcrypt from "bcryptjs";
import readline from "node:readline";
import { loadEnv, dbConfigFromEnv } from "./lib/env.mjs";
import { runMigrations } from "./lib/migrator.mjs";

loadEnv();
const args = process.argv.slice(2);
const arg = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const email = (arg("email") || "").trim().toLowerCase();
const name = (arg("name") || "Administrator").trim();
const role = arg("role") || "owner";

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error("Usage: npm run admin:create -- --email you@example.com --name \"Your Name\"");
  process.exit(1);
}
if (!["owner", "admin", "manager", "viewer"].includes(role)) {
  console.error("--role must be owner, admin, manager or viewer"); process.exit(1);
}

async function readPassword() {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = (s) => { if (s.includes("Password")) process.stdout.write(s); };
  const pw = await new Promise((res) => rl.question("Password (min 12 chars): ", res));
  rl.close(); process.stdout.write("\n");
  return pw;
}

const db = dbConfigFromEnv();
if (!db.ok) { console.error(`Database not configured. Missing: ${db.missing.join(", ")}`); process.exit(1); }
const password = await readPassword();
if (!password || password.length < 12) { console.error("Password must be at least 12 characters."); process.exit(1); }

const conn = await mysql.createConnection(db.config);
try {
  await runMigrations(conn, (m) => console.log(m));
  const hash = await bcrypt.hash(password, 12);
  const [existing] = await conn.query("SELECT id FROM users WHERE email = ?", [email]);
  if (existing.length) {
    await conn.query("UPDATE users SET password_hash = ?, password_changed_at = UTC_TIMESTAMP(), status = 'active' WHERE id = ?", [hash, existing[0].id]);
    await conn.query("DELETE FROM sessions WHERE user_id = ?", [existing[0].id]);
    console.log(`Password reset for ${email}. Existing sessions were signed out.`);
  } else {
    await conn.query("INSERT INTO users (email, name, password_hash, role, password_changed_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())", [email, name, hash, role]);
    console.log(`Created ${role} account ${email}.`);
  }
  await conn.query("INSERT INTO audit_logs (action, entity_type, details) VALUES ('user.cli_create_or_reset', 'user', ?)", [JSON.stringify({ email })]);
} finally {
  await conn.end();
}
