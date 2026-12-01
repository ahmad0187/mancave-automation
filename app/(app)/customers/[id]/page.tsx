import Link from "next/link";
import { notFound } from "next/navigation";
import { Pencil } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { getCustomer } from "@/lib/customers";
import { getSettings } from "@/lib/settings";
import { query } from "@/lib/db";
import { countryName } from "@/lib/phone";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/misc";
import { ConsentBadge, RecipientStatus, ChannelBadge, customerStatusLabel } from "@/components/status";
import { CustomerActions, NoteForm } from "@/components/customers/customer-actions";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Customer" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser("customers:view");
  const id = Number((await params).id);
  const data = Number.isInteger(id) && id > 0 ? await getCustomer(id) : null;
  if (!data) notFound();
  const { timezone } = await getSettings();
  const c = data.customer as Record<string, unknown>;
  const [notes, activity, messages] = await Promise.all([
    query<{ id: number; body: string; created_at: Date; author: string | null }>("SELECT n.id, n.body, n.created_at, u.name AS author FROM customer_notes n LEFT JOIN users u ON u.id = n.user_id WHERE n.customer_id = ? ORDER BY n.id DESC LIMIT 50", [id]),
    query<{ id: number; activity_type: string; description: string; created_at: Date; author: string | null }>("SELECT a.id, a.activity_type, a.description, a.created_at, u.name AS author FROM customer_activity a LEFT JOIN users u ON u.id = a.user_id WHERE a.customer_id = ? ORDER BY a.id DESC LIMIT 100", [id]),
    query<{ id: number; channel: string; direction: string; status: string; subject: string | null; body: string | null; created_at: Date; campaign_id: number | null; campaign_name: string | null }>(
      "SELECT m.id, m.channel, m.direction, m.status, m.subject, LEFT(m.body, 300) AS body, m.created_at, m.campaign_id, c.name AS campaign_name FROM messages m LEFT JOIN campaigns c ON c.id = m.campaign_id WHERE m.customer_id = ? ORDER BY m.id DESC LIMIT 50",
      [id],
    ),
  ]);
  const consent = (ch: string) => data.consents.find((x) => x.channel === ch);
  const wa = consent("whatsapp");
  const em = consent("email");
  const str = (k: string) => (c[k] == null || c[k] === "" ? null : String(c[k]));
  const editable = can(user.role, "customers:edit");

  return (
    <>
      <PageHeader
        title={str("full_name") ?? `Customer #${id}`}
        description={<span className="flex flex-wrap items-center gap-2"><Badge variant="muted">{customerStatusLabel(String(c.status))}</Badge> {data.tags.map((t) => <Badge key={t.id} variant="secondary">{t.name}</Badge>)}</span>}
        actions={
          <>
            {editable && (
              <Button variant="outline" asChild>
                <Link href={`/customers/${id}/edit`}><Pencil /> Edit</Link>
              </Button>
            )}
            <CustomerActions
              id={id}
              canEdit={editable}
              canDelete={can(user.role, "customers:delete")}
              whatsappOptedOut={Number(c.whatsapp_opted_out) === 1}
              emailUnsubscribed={Number(c.email_unsubscribed) === 1}
              hasWhatsapp={!!str("whatsapp_number")}
              hasEmail={!!str("email")}
            />
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Details</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid gap-3 text-sm">
                {[
                  ["Email", str("email")],
                  ["Phone", str("phone")],
                  ["WhatsApp", str("whatsapp_number")],
                  ["City", str("city")],
                  ["Country", str("country") ? countryName(str("country")) : null],
                  ["Source", str("source") === "import" ? `Import #${c.import_id ?? "?"}${c.import_file_name ? ` (${c.import_file_name})` : ""}` : "Added manually"],
                  ["Created", formatDateTime(c.created_at as Date, timezone)],
                  ["Updated", formatDateTime(c.updated_at as Date, timezone)],
                  ["Last WhatsApp reply", c.last_inbound_whatsapp_at ? formatDateTime(c.last_inbound_whatsapp_at as Date, timezone) : null],
                ].map(([k, v]) => (
                  <div key={k as string} className="grid grid-cols-[110px_1fr] gap-2">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="break-all">{v ?? <span className="text-muted-foreground">—</span>}</dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Consent</CardTitle>
              <CardDescription>Stored separately per channel.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {[
                ["WhatsApp", wa, Number(c.whatsapp_opted_out) === 1, c.whatsapp_opted_out_at],
                ["Email", em, Number(c.email_unsubscribed) === 1, c.email_unsubscribed_at],
              ].map(([label, rec, out, outAt]) => {
                const r = rec as typeof wa;
                return (
                  <div key={label as string} className="rounded-lg border p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{label as string}</span>
                      <ConsentBadge status={r?.status} optedOut={out as boolean} />
                    </div>
                    <div className="mt-2 grid gap-1 text-xs text-muted-foreground">
                      {r?.granted_at && <span>Granted: {formatDateTime(r.granted_at, timezone)}</span>}
                      {r?.source && <span>Source: {r.source}</span>}
                      {r?.evidence && <span>Evidence: {r.evidence}</span>}
                      {r?.revoked_at && <span>Revoked: {formatDateTime(r.revoked_at, timezone)}</span>}
                      {(out as boolean) && <span className="text-destructive">Opted out {outAt ? formatDateTime(outAt as Date, timezone) : ""}</span>}
                      {!r && !out && <span>No consent recorded.</span>}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader><CardTitle>Notes</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              {editable && <NoteForm id={id} />}
              {notes.length === 0 ? (
                <p className="text-sm text-muted-foreground">No notes yet.</p>
              ) : (
                <ul className="space-y-3">
                  {notes.map((n) => (
                    <li key={n.id} className="rounded-lg bg-muted/50 p-3 text-sm">
                      <p className="whitespace-pre-wrap">{n.body}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{n.author ?? "Unknown"} · {formatDateTime(n.created_at, timezone)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Messages</CardTitle></CardHeader>
            <CardContent>
              {messages.length === 0 ? (
                <p className="text-sm text-muted-foreground">No messages sent or received yet.</p>
              ) : (
                <ul className="divide-y">
                  {messages.map((m) => (
                    <li key={m.id} className="flex flex-col gap-1 py-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <ChannelBadge channel={m.channel} />
                        <Badge variant="outline">{m.direction === "inbound" ? "Received" : "Sent"}</Badge>
                        <RecipientStatus status={m.status} />
                        {m.campaign_id && <Link className="text-xs hover:underline" href={`/campaigns/${m.campaign_id}`}>{m.campaign_name}</Link>}
                        <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(m.created_at, timezone)}</span>
                      </div>
                      {m.subject && <p className="font-medium">{m.subject}</p>}
                      {m.body && <p className="line-clamp-2 text-muted-foreground">{m.body}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Activity history</CardTitle></CardHeader>
            <CardContent>
              {activity.length === 0 ? (
                <p className="text-sm text-muted-foreground">No activity yet.</p>
              ) : (
                <ol className="relative space-y-4 border-l pl-5">
                  {activity.map((a) => (
                    <li key={a.id} className="text-sm">
                      <span className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full bg-primary/70" />
                      <p>{a.description}</p>
                      <p className="text-xs text-muted-foreground">{formatDateTime(a.created_at, timezone)}{a.author ? ` · ${a.author}` : ""}</p>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
