import "server-only";
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { env, ConfigError } from "./env";

declare global {
  var __acceltorPool: Pool | undefined;
}

export type DbConn = Pool | PoolConnection;
export type Row = RowDataPacket & Record<string, unknown>;
export type Param = string | number | boolean | null | Date | Buffer | Array<string | number>;

function createPool(): Pool {
  const e = env();
  const missing = (["DATABASE_HOST", "DATABASE_NAME", "DATABASE_USER"] as const).filter((k) => !e[k]);
  if (missing.length) {
    throw new ConfigError(
      `Database is not configured. Set ${missing.join(", ")} (Hostinger hPanel → Databases → MySQL Databases).`,
      [...missing],
    );
  }
  const pool = mysql.createPool({
    host: e.DATABASE_HOST,
    port: Number(e.DATABASE_PORT || 3306),
    database: e.DATABASE_NAME,
    user: e.DATABASE_USER,
    password: e.DATABASE_PASSWORD || "",
    connectionLimit: Math.max(1, Math.min(20, Number(e.DATABASE_CONNECTION_LIMIT || 5))),
    waitForConnections: true,
    queueLimit: 100,
    timezone: "Z",
    charset: "utf8mb4",
    dateStrings: false,
    supportBigNumbers: true,
    bigNumberStrings: false,
    enableKeepAlive: true,
    namedPlaceholders: false,
  });
  // Every connection works in UTC so NOW()/CURRENT_TIMESTAMP are UTC.
  pool.on("connection", (conn) => {
    conn.query("SET time_zone = '+00:00'");
  });
  return pool;
}

export function pool(): Pool {
  if (!globalThis.__acceltorPool) globalThis.__acceltorPool = createPool();
  return globalThis.__acceltorPool;
}

export async function query<T = Row>(sql: string, params: Param[] = [], conn: DbConn = pool()): Promise<T[]> {
  const [rows] = await conn.query<RowDataPacket[]>(sql, params);
  return rows as unknown as T[];
}

export async function queryOne<T = Row>(sql: string, params: Param[] = [], conn: DbConn = pool()): Promise<T | null> {
  const rows = await query<T>(sql, params, conn);
  return rows[0] ?? null;
}

export async function execute(sql: string, params: Param[] = [], conn: DbConn = pool()): Promise<ResultSetHeader> {
  const [res] = await conn.query<ResultSetHeader>(sql, params);
  return res;
}

export async function transaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool().getConnection();
  try {
    await conn.query("SET time_zone = '+00:00'");
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}

/** MySQL returns JSON columns as objects, MariaDB as strings — accept both. */
export function parseJson<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  if (Buffer.isBuffer(value)) return parseJson(value.toString("utf8"), fallback);
  return value as T;
}

/** Builds "?, ?, ?" for IN clauses. Callers must ensure the list is non-empty. */
export function placeholders(n: number): string {
  return new Array(n).fill("?").join(", ");
}

export function toDbDate(d: Date): string {
  return d.toISOString().slice(0, 19).replace("T", " ");
}

export function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "ER_DUP_ENTRY";
}
