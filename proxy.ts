import { NextResponse, type NextRequest } from "next/server";

// Fast cookie-presence gate. Real session validation happens server-side in
// every page (requireUser) and API route (route()), which check the database.
const PUBLIC = [/^\/login/, /^\/setup/, /^\/unsubscribe/, /^\/api\//, /^\/_next\//, /^\/favicon/];

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  const hasSession = req.cookies.has("__Host-ao_session") || req.cookies.has("ao_session");
  if (!hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.svg).*)"] };
