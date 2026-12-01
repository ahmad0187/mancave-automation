import { NextResponse } from "next/server";
import { queryOne } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Public liveness check. Reveals nothing beyond whether the database answers. */
export async function GET() {
  try {
    await queryOne("SELECT 1 AS ok");
    return NextResponse.json({ ok: true, database: "up" });
  } catch {
    return NextResponse.json({ ok: false, database: "down" }, { status: 503 });
  }
}
