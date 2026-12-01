import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { ConfigError, config } from "./env";
import { getSession, type SessionUser } from "./auth/session";
import { can, type Permission } from "./auth/rbac";
import { metaFromHeaders, type RequestMeta } from "./request";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const CSRF_HEADER = "x-acceltor-request";

type Ctx<P> = { req: NextRequest; user: SessionUser; params: P; meta: RequestMeta };
type Handler<P> = (ctx: Ctx<P>) => Promise<Response | unknown>;

/**
 * CSRF defence for cookie-authenticated mutations: requires a custom header
 * (cross-site pages cannot send it without a CORS preflight we never allow)
 * and, when present, an Origin that matches this application.
 */
function checkCsrf(req: NextRequest) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return;
  if (req.headers.get(CSRF_HEADER) !== "1") throw new ApiError(403, "Request blocked by CSRF protection. Refresh the page and try again.");
  const origin = req.headers.get("origin");
  if (origin) {
    const allowed = new Set([new URL(config.appUrl()).host, req.headers.get("x-forwarded-host"), req.headers.get("host")].filter(Boolean));
    let host = "";
    try {
      host = new URL(origin).host;
    } catch {
      /* invalid origin */
    }
    if (!allowed.has(host)) throw new ApiError(403, "Request origin not allowed.");
  }
}

export function errorResponse(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    const fields = err.status === 422 && err.details && typeof err.details === "object" ? err.details : undefined;
    return NextResponse.json({ error: err.message, details: err.details, fields }, { status: err.status });
  }
  if (err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of err.issues) {
      const key = issue.path.join(".") || "_";
      if (!fields[key]) fields[key] = issue.message;
    }
    return NextResponse.json({ error: "Please fix the highlighted fields.", fields }, { status: 422 });
  }
  if (err instanceof ConfigError) {
    return NextResponse.json({ error: err.message, missing: err.missing }, { status: 503 });
  }
  console.error("[api] unhandled error", err);
  return NextResponse.json({ error: "Something went wrong on the server. Check the application logs for details." }, { status: 500 });
}

export function route<P = Record<string, string>>(permission: Permission | null, handler: Handler<P>) {
  return async (req: NextRequest, context: { params: Promise<P> }) => {
    try {
      checkCsrf(req);
      const user = await getSession();
      if (!user) throw new ApiError(401, "Your session has expired. Please sign in again.");
      if (permission && !can(user.role, permission)) throw new ApiError(403, "You do not have permission to do this.");
      const params = (await context?.params) ?? ({} as P);
      const result = await handler({ req, user, params, meta: metaFromHeaders(req.headers) });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export async function parseBody<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new ApiError(400, "Invalid JSON body.");
  }
  return schema.parse(json);
}

export function intParam(v: string | undefined, name = "id"): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) throw new ApiError(400, `Invalid ${name}.`);
  return n;
}

export function csvResponse(filename: string, csv: string): Response {
  return new Response("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename.replace(/[^\w.-]/g, "_")}"`,
      "Cache-Control": "no-store",
    },
  });
}
