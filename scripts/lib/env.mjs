// Minimal .env loader for CLI scripts (Next.js loads .env itself at runtime).
import fs from "node:fs";
import path from "node:path";

export function loadEnv() {
  for (const file of [".env", ".env.local", ".env.production"]) {
    const p = path.join(process.cwd(), file);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let v = m[2];
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (process.env[m[1]] === undefined) process.env[m[1]] = v;
    }
  }
}

export function dbConfigFromEnv() {
  const missing = ["DATABASE_HOST", "DATABASE_NAME", "DATABASE_USER"].filter((k) => !process.env[k]);
  if (missing.length) return { ok: false, missing };
  return {
    ok: true,
    config: {
      host: process.env.DATABASE_HOST,
      port: Number(process.env.DATABASE_PORT || 3306),
      database: process.env.DATABASE_NAME,
      user: process.env.DATABASE_USER,
      password: process.env.DATABASE_PASSWORD || "",
      timezone: "Z",
      charset: "utf8mb4",
    },
  };
}
