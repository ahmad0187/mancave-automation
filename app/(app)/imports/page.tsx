import Link from "next/link";
import { Upload } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { query } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Imports" };

export default async function ImportsPage() {
  const user = await requireUser("customers:view");
  const { timezone } = await getSettings();
  const rows = await query<Record<string, unknown>>("SELECT i.id, i.file_name, i.status, i.total_rows, i.created_count, i.updated_count, i.skipped_count, i.invalid_count, i.failed_count, i.created_at, u.name AS user_name FROM imports i LEFT JOIN users u ON u.id = i.user_id ORDER BY i.id DESC LIMIT 200");
  return (
    <>
      <PageHeader title="Imports" description="History of customer list uploads." actions={can(user.role, "imports:run") && <Button asChild><Link href="/imports/new"><Upload /> New import</Link></Button>} />
      <Card>
        {rows.length === 0 ? (
          <div className="p-6"><EmptyState icon={Upload} title="No imports yet" description="Upload a CSV or Excel file of customers to get started." action={can(user.role, "imports:run") && <Button asChild><Link href="/imports/new">Import customers</Link></Button>} /></div>
        ) : (
          <Table>
            <THead><TR><TH>File</TH><TH>Status</TH><TH className="text-right">Rows</TH><TH className="text-right">New</TH><TH className="text-right">Updated</TH><TH className="text-right">Duplicates</TH><TH className="text-right">Invalid/failed</TH><TH>Uploaded</TH></TR></THead>
            <TBody>
              {rows.map((r) => (
                <TR key={String(r.id)}>
                  <TD><Link href={`/imports/${r.id}`} className="font-medium hover:underline">{String(r.file_name)}</Link></TD>
                  <TD><Badge variant={r.status === "completed" ? "success" : r.status === "cancelled" ? "muted" : r.status === "failed" ? "destructive" : "warning"}>{String(r.status)}</Badge></TD>
                  <TD className="text-right tabular-nums">{Number(r.total_rows).toLocaleString()}</TD>
                  <TD className="text-right tabular-nums">{Number(r.created_count).toLocaleString()}</TD>
                  <TD className="text-right tabular-nums">{Number(r.updated_count).toLocaleString()}</TD>
                  <TD className="text-right tabular-nums">{Number(r.skipped_count).toLocaleString()}</TD>
                  <TD className="text-right tabular-nums">{(Number(r.invalid_count) + Number(r.failed_count)).toLocaleString()}</TD>
                  <TD className="text-xs text-muted-foreground">{formatDateTime(r.created_at as Date, timezone)}{r.user_name ? ` · ${r.user_name}` : ""}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
