import Link from "next/link";
import { FileText, Plus } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { listTemplates } from "@/lib/templates";
import { getSettings } from "@/lib/settings";
import { integrationStatus } from "@/lib/env";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, EmptyState, PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ChannelBadge } from "@/components/status";
import { SyncMetaButton } from "@/components/templates/sync-button";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Templates" };

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const user = await requireUser("campaigns:view");
  const sp = await searchParams;
  const channel = sp.channel === "email" || sp.channel === "whatsapp" ? sp.channel : undefined;
  const [templates, { timezone }] = await Promise.all([listTemplates(channel), getSettings()]);
  const editable = can(user.role, "templates:edit");
  const wa = integrationStatus().whatsapp;
  return (
    <>
      <PageHeader
        title="Message templates"
        description="Reusable WhatsApp and email content with personalization."
        actions={
          editable && (
            <>
              <SyncMetaButton disabled={!wa.configured} />
              <Button variant="outline" asChild><Link href="/templates/new?channel=email"><Plus /> Email template</Link></Button>
              <Button asChild><Link href="/templates/new?channel=whatsapp"><Plus /> WhatsApp template</Link></Button>
            </>
          )
        }
      />
      {!wa.configured && <Alert tone="info" className="mb-4">Connect WhatsApp in Settings to submit WhatsApp templates to Meta from this app.</Alert>}
      <div className="mb-4 flex gap-2 text-sm">
        {[["", "All"], ["whatsapp", "WhatsApp"], ["email", "Email"]].map(([v, l]) => (
          <Link key={v} href={v ? `/templates?channel=${v}` : "/templates"} className={`rounded-full border px-3 py-1 ${(channel ?? "") === v ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent"}`}>{l}</Link>
        ))}
      </div>
      <Card>
        {templates.length === 0 ? (
          <div className="p-6"><EmptyState icon={FileText} title="No templates yet" description="Create an email template, or a WhatsApp template — start from one of the ready-made examples and submit it to Meta from here." /></div>
        ) : (
          <Table>
            <THead><TR><TH>Name</TH><TH>Channel</TH><TH>Status</TH><TH>Meta approval</TH><TH>Variables</TH><TH>Updated</TH></TR></THead>
            <TBody>
              {templates.map((t) => (
                <TR key={t.id}>
                  <TD>
                    {editable ? <Link href={`/templates/${t.id}`} className="font-medium hover:underline">{t.name}</Link> : <span className="font-medium">{t.name}</span>}
                    <div className="text-xs text-muted-foreground">{t.channel === "email" ? t.subject : `${t.meta_template_name} · ${t.meta_language}`}</div>
                  </TD>
                  <TD><ChannelBadge channel={t.channel} /></TD>
                  <TD><Badge variant={t.status === "active" ? "success" : "muted"}>{t.status}</Badge></TD>
                  <TD>{t.channel === "whatsapp" ? <Badge variant={t.meta_status === "APPROVED" ? "success" : t.meta_status === "REJECTED" ? "destructive" : "warning"}>{t.meta_status.replace(/_/g, " ")}</Badge> : <span className="text-xs text-muted-foreground">n/a</span>}</TD>
                  <TD className="text-xs">{t.variables.length ? t.variables.join(", ") : "—"}</TD>
                  <TD className="text-xs text-muted-foreground">{formatDateTime(t.updated_at, timezone)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
