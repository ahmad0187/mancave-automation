import Link from "next/link";
import { Plus, Upload, Users } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { listCustomers } from "@/lib/customers";
import { filtersFromSearch } from "@/lib/segments";
import { getSettings } from "@/lib/settings";
import { query } from "@/lib/db";
import { countryName } from "@/lib/phone";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ConsentBadge, customerStatusLabel } from "@/components/status";
import { Pagination } from "@/components/app/pagination";
import { CustomerFilterBar } from "@/components/customers/filter-bar";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Customers" };

type SP = Record<string, string | undefined>;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireUser("customers:view");
  const sp = await searchParams;
  const filters = filtersFromSearch(sp);
  const page = Math.max(1, Number(sp.page || 1));
  const [{ timezone }, data, tags, countries] = await Promise.all([
    getSettings(),
    listCustomers(filters, { sort: sp.sort, page }),
    query<{ id: number; name: string }>("SELECT id, name FROM tags ORDER BY name"),
    query<{ country: string }>("SELECT DISTINCT country FROM customers WHERE country IS NOT NULL ORDER BY country"),
  ]);
  const qs = (p: number) => {
    const u = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
    u.set("page", String(p));
    return `/customers?${u}`;
  };
  const anyFilter = ["q", "status", "wa", "em", "tag", "country", "city", "import"].some((k) => sp[k]);
  const editable = can(user.role, "customers:edit");

  return (
    <>
      <PageHeader
        title="Customers"
        description="Everyone in the Man Cave customer list, with consent status per channel."
        actions={
          editable && (
            <>
              <Button variant="outline" asChild>
                <Link href="/imports/new"><Upload /> Import</Link>
              </Button>
              <Button asChild>
                <Link href="/customers/new"><Plus /> Add customer</Link>
              </Button>
            </>
          )
        }
      />
      <CustomerFilterBar tags={tags} countries={countries.map((c) => ({ code: c.country, name: countryName(c.country) }))} canSaveSegment={can(user.role, "segments:edit")} filtersJson={JSON.stringify(filters)} />
      <Card className="mt-4">
        {data.rows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Users}
              title={anyFilter ? "No customers match these filters" : "No customers yet"}
              description={anyFilter ? "Try clearing some filters." : "Add customers one by one, or import a CSV/Excel list with consent information."}
              action={!anyFilter && editable ? <Button asChild><Link href="/imports/new">Import customers</Link></Button> : undefined}
            />
          </div>
        ) : (
          <>
            <Table>
              <THead>
                <TR>
                  <TH>Name</TH>
                  <TH>Contact</TH>
                  <TH>Location</TH>
                  <TH>Status</TH>
                  <TH>WhatsApp</TH>
                  <TH>Email</TH>
                  <TH>Tags</TH>
                  <TH>Added</TH>
                </TR>
              </THead>
              <TBody>
                {data.rows.map((c) => (
                  <TR key={c.id}>
                    <TD>
                      <Link href={`/customers/${c.id}`} className="font-medium hover:underline">{c.full_name || <span className="text-muted-foreground">Unnamed #{c.id}</span>}</Link>
                    </TD>
                    <TD className="text-xs">
                      <div>{c.email || <span className="text-muted-foreground">—</span>}</div>
                      <div className="text-muted-foreground">{c.whatsapp_number || c.phone || "—"}</div>
                    </TD>
                    <TD className="text-xs">{[c.city, c.country && countryName(c.country)].filter(Boolean).join(", ") || "—"}</TD>
                    <TD><Badge variant={c.status === "do_not_contact" ? "destructive" : c.status === "vip" ? "default" : "muted"}>{customerStatusLabel(c.status)}</Badge></TD>
                    <TD><ConsentBadge status={c.whatsapp_consent} optedOut={!!c.whatsapp_opted_out} /></TD>
                    <TD><ConsentBadge status={c.email_consent} optedOut={!!c.email_unsubscribed} /></TD>
                    <TD>
                      <div className="flex max-w-48 flex-wrap gap-1">
                        {(c.tags ?? "").split("||").filter(Boolean).slice(0, 3).map((t) => <Badge key={t} variant="secondary">{t}</Badge>)}
                      </div>
                    </TD>
                    <TD className="text-xs whitespace-nowrap text-muted-foreground">{formatDate(c.created_at, timezone)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pagination page={data.page} pages={data.pages} total={data.total} hrefFor={qs} />
          </>
        )}
      </Card>
    </>
  );
}
