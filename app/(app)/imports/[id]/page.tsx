import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { queryOne, query, parseJson } from "@/lib/db";
import { getSettings } from "@/lib/settings";
import { countryOptions } from "@/lib/phone";
import { config } from "@/lib/env";
import { guessMapping } from "@/lib/imports/parse";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ImportWizard, ResultGrid } from "@/components/imports/import-wizard";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Import" };

export default async function ImportPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser("customers:view");
  const id = Number((await params).id);
  const imp = Number.isInteger(id) && id > 0 ? await queryOne<Record<string, unknown>>("SELECT i.*, u.name AS user_name FROM imports i LEFT JOIN users u ON u.id = i.user_id WHERE i.id = ?", [id]) : null;
  if (!imp) notFound();
  const { timezone } = await getSettings();
  const status = String(imp.status);

  if (status === "uploaded" || status === "analyzed" || status === "importing") {
    const headers = parseJson<string[]>(imp.headers, []);
    const rows = parseJson<string[][]>(imp.raw_rows, []);
    const mapping = parseJson<Record<string, number>>(imp.mapping, {});
    return (
      <>
        <PageHeader title={`Import: ${imp.file_name}`} description={status === "importing" ? "This import was interrupted. Continue to finish it — rows already imported are not repeated." : "Continue mapping and validating this file."} />
        <ImportWizard
          countries={countryOptions()}
          defaultCountry={config.defaultCountry() ?? ""}
          resume={status === "importing"}
          initial={{ id, headers, preview: rows.slice(0, 20), totalRows: Number(imp.total_rows), mapping: Object.keys(mapping).length ? mapping : guessMapping(headers), fileName: String(imp.file_name) }}
        />
      </>
    );
  }

  const errors = await query<{ row_no: number; error_type: string; message: string }>("SELECT row_no, error_type, message FROM import_errors WHERE import_id = ? ORDER BY row_no LIMIT 200", [id]);
  return (
    <>
      <PageHeader
        title={`Import: ${imp.file_name}`}
        description={`Uploaded ${formatDateTime(imp.created_at as Date, timezone)}${imp.user_name ? ` by ${imp.user_name}` : ""}`}
        actions={
          <>
            {errors.length > 0 && <Button variant="outline" asChild><a href={`/api/imports/${id}/errors`}><Download /> Error report (CSV)</a></Button>}
            <Button asChild><Link href={`/customers?import=${id}`}>View customers</Link></Button>
          </>
        }
      />
      {status === "cancelled" && <Alert tone="info" className="mb-4">This import was cancelled and its data discarded.</Alert>}
      {status === "failed" && <Alert tone="error" className="mb-4">{String(imp.error_message ?? "Import failed.")}</Alert>}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2">Results <Badge variant={status === "completed" ? "success" : "muted"}>{status}</Badge></CardTitle></CardHeader>
        <CardContent>
          <ResultGrid r={{ total_rows: Number(imp.total_rows), created_count: Number(imp.created_count), updated_count: Number(imp.updated_count), skipped_count: Number(imp.skipped_count), invalid_count: Number(imp.invalid_count), failed_count: Number(imp.failed_count) }} />
        </CardContent>
      </Card>
      {errors.length > 0 && (
        <Card className="mt-6">
          <CardHeader><CardTitle>Rows not imported</CardTitle></CardHeader>
          <Table>
            <THead><TR><TH>Row</TH><TH>Type</TH><TH>Problem</TH></TR></THead>
            <TBody>
              {errors.map((e) => (
                <TR key={`${e.row_no}-${e.error_type}`}>
                  <TD className="tabular-nums">{e.row_no}</TD>
                  <TD><Badge variant={e.error_type === "duplicate" ? "secondary" : "destructive"}>{e.error_type}</Badge></TD>
                  <TD className="text-xs">{e.message}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </>
  );
}
