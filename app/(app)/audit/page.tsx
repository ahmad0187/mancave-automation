import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { getSettings } from "@/lib/settings";
import { query, queryOne, parseJson } from "@/lib/db";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Pagination } from "@/components/app/pagination";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Audit log" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ page?: string; action?: string }> }) {
  await requireUser("audit:view");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page || 1));
  const action = (sp.action ?? "").replace(/[^a-z_.]/g, "");
  const where = action ? "WHERE a.action LIKE ?" : "";
  const params = action ? [`${action}%`] : [];
  const { timezone } = await getSettings();
  const total = await queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM audit_logs a ${where}`, params);
  const rows = await query<{ id: number; action: string; entity_type: string | null; entity_id: string | null; details: unknown; ip: string | null; created_at: Date; user_name: string | null }>(
    `SELECT a.id, a.action, a.entity_type, a.entity_id, a.details, a.ip, a.created_at, u.name AS user_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id ${where} ORDER BY a.id DESC LIMIT 50 OFFSET ?`,
    [...params, (page - 1) * 50],
  );
  const pages = Math.max(1, Math.ceil(Number(total?.n ?? 0) / 50));
  const link = (type: string | null, id: string | null) => {
    if (!id) return null;
    const base = { customer: "/customers", campaign: "/campaigns", import: "/imports", segment: "/segments", template: "/templates" }[type ?? ""];
    return base ? <Link className="hover:underline" href={`${base}/${id}`}>{type} #{id}</Link> : `${type} #${id}`;
  };
  return (
    <>
      <PageHeader title="Audit log" description="Security-relevant actions: sign-ins, data changes, imports, campaign launches and settings changes." />
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        {["", "auth", "customer", "import", "campaign", "template", "settings", "user"].map((a) => (
          <Link key={a} href={a ? `/audit?action=${a}` : "/audit"} className={`rounded-full border px-3 py-1 ${action === a ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent"}`}>{a || "All"}</Link>
        ))}
      </div>
      <Card>
        <Table>
          <THead><TR><TH>When</TH><TH>User</TH><TH>Action</TH><TH>Target</TH><TH>Details</TH><TH>IP</TH></TR></THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id}>
                <TD className="text-xs whitespace-nowrap">{formatDateTime(r.created_at, timezone)}</TD>
                <TD className="text-sm">{r.user_name ?? <span className="text-muted-foreground">system</span>}</TD>
                <TD><code className="text-xs">{r.action}</code></TD>
                <TD className="text-xs">{link(r.entity_type, r.entity_id)}</TD>
                <TD className="max-w-md truncate text-xs text-muted-foreground">{r.details ? JSON.stringify(parseJson(r.details, {})) : ""}</TD>
                <TD className="text-xs text-muted-foreground">{r.ip}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
        <Pagination page={page} pages={pages} total={Number(total?.n ?? 0)} hrefFor={(p) => `/audit?page=${p}${action ? `&action=${action}` : ""}`} />
      </Card>
    </>
  );
}
