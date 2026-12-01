import { NextResponse, type NextRequest } from "next/server";
import { destroySession, getSession } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { metaFromHeaders } from "@/lib/request";
import { errorResponse, ApiError, CSRF_HEADER } from "@/lib/api";

export async function POST(req: NextRequest) {
  try {
    if (req.headers.get(CSRF_HEADER) !== "1") throw new ApiError(403, "Request blocked by CSRF protection.");
    const user = await getSession();
    await destroySession();
    if (user) await audit({ userId: user.id, action: "auth.logout", entityType: "user", entityId: user.id, meta: metaFromHeaders(req.headers) });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
