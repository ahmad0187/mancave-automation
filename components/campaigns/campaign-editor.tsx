"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, NativeSelect, Textarea, Checkbox } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AiAssistant } from "@/components/ai/ai-assistant";
import { EmailPreview, WhatsAppBubble, renderPositional } from "@/components/templates/previews";
import { api, ClientApiError } from "@/lib/client/api";
import { VARIABLES } from "@/lib/personalize";

export type CampaignValues = {
  name: string;
  description: string;
  channel: "whatsapp" | "email";
  audience_type: "segment" | "customers" | "all";
  segment_id: number | null;
  customer_ids: number[];
  template_id: number | null;
  subject: string;
  body: string;
  html_body: string;
};

type Template = { id: number; name: string; channel: string; status: string; subject: string | null; body: string; html_body: string | null; meta_status: string; meta_template_name: string | null; meta_param_mapping: string[]; header_type?: string };
type CustomerLite = { id: number; full_name: string | null; email: string | null; whatsapp_number: string | null };

export function CampaignEditor({ id, initial, segments, templates, ai, initialCustomers = [] }: { id?: number; initial: CampaignValues; segments: { id: number; name: string }[]; templates: Template[]; ai: { enabled: boolean; configured: boolean }; initialCustomers?: CustomerLite[] }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [picked, setPicked] = useState<CustomerLite[]>(initialCustomers);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<CustomerLite[]>([]);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof CampaignValues>(k: K, val: CampaignValues[K]) => setV((s) => ({ ...s, [k]: val }));
  const channelTemplates = templates.filter((t) => t.channel === v.channel && t.status !== "archived");
  const waTemplate = v.channel === "whatsapp" ? templates.find((t) => t.id === v.template_id) : undefined;

  useEffect(() => {
    if (v.audience_type !== "customers" || search.trim().length < 2) return;
    const t = setTimeout(async () => {
      try {
        const r = await api<{ rows: CustomerLite[] }>(`/api/customers?pageSize=10&filters=${encodeURIComponent(JSON.stringify({ search }))}`);
        setResults(r.rows);
      } catch {
        setResults([]);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [search, v.audience_type]);

  function applyTemplate(tid: number | null) {
    set("template_id", tid);
    const t = templates.find((x) => x.id === tid);
    if (t && v.channel === "email") setV((s) => ({ ...s, template_id: tid, subject: t.subject ?? "", body: t.body, html_body: t.html_body ?? "" }));
  }

  async function save() {
    setBusy(true);
    setFields({});
    setError(null);
    try {
      const body = { ...v, customer_ids: picked.map((p) => p.id) };
      const r = await api<{ id?: number }>(id ? `/api/campaigns/${id}` : "/api/campaigns", { method: id ? "PUT" : "POST", body });
      toast.success("Draft saved");
      if (!id && r.id) router.push(`/campaigns/${r.id}`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ClientApiError) setFields(e.fields ?? {});
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && <Alert tone="error">{error}</Alert>}
      <Card>
        <CardHeader><CardTitle>1. Campaign</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" error={fields.name}><Input value={v.name} onChange={(e) => set("name", e.target.value)} maxLength={150} placeholder="e.g. December beard-care offer" /></Field>
          <Field label="Channel">
            <NativeSelect value={v.channel} onChange={(e) => setV((s) => ({ ...s, channel: e.target.value as "whatsapp" | "email", template_id: null }))}>
              <option value="whatsapp">WhatsApp</option>
              <option value="email">Email</option>
            </NativeSelect>
          </Field>
          <Field label="Description (internal)" className="sm:col-span-2"><Textarea rows={2} value={v.description} onChange={(e) => set("description", e.target.value)} maxLength={1000} /></Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>2. Audience</CardTitle><CardDescription>Only customers with consent for this channel will receive it. Others are listed as excluded before you launch.</CardDescription></CardHeader>
        <CardContent className="grid gap-4">
          <Tabs value={v.audience_type} onValueChange={(x) => set("audience_type", x as CampaignValues["audience_type"])}>
            <TabsList><TabsTrigger value="segment">Saved segment</TabsTrigger><TabsTrigger value="customers">Pick customers</TabsTrigger><TabsTrigger value="all">All customers</TabsTrigger></TabsList>
            <TabsContent value="segment">
              {segments.length === 0 ? (
                <Alert tone="info">No segments yet. <Link href="/segments/new">Create a segment</Link> first, or pick customers individually.</Alert>
              ) : (
                <NativeSelect value={v.segment_id ?? ""} onChange={(e) => set("segment_id", e.target.value ? Number(e.target.value) : null)}>
                  <option value="">— Choose a segment —</option>
                  {segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </NativeSelect>
              )}
            </TabsContent>
            <TabsContent value="customers" className="grid gap-3">
              <div className="relative">
                <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customers by name, email or phone…" />
              </div>
              {search.trim().length >= 2 && results.length > 0 && (
                <ul className="max-h-56 divide-y overflow-auto rounded-md border">
                  {results.map((c) => (
                    <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                      <Checkbox checked={picked.some((p) => p.id === c.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, c] : p.filter((x) => x.id !== c.id)))} />
                      <span className="font-medium">{c.full_name || `#${c.id}`}</span>
                      <span className="text-xs text-muted-foreground">{v.channel === "email" ? c.email : c.whatsapp_number}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap gap-1">
                {picked.map((p) => (
                  <Badge key={p.id} variant="secondary">
                    {p.full_name || `#${p.id}`}
                    <button onClick={() => setPicked((x) => x.filter((y) => y.id !== p.id))} aria-label="Remove"><X /></button>
                  </Badge>
                ))}
                {picked.length === 0 && <span className="text-xs text-muted-foreground">No customers selected.</span>}
              </div>
            </TabsContent>
            <TabsContent value="all"><Alert tone="info">Every customer is selected; those without consent for this channel are excluded automatically.</Alert></TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <CardHeader>
            <CardTitle>3. Message</CardTitle>
            <CardDescription>
              {v.channel === "whatsapp"
                ? "Business-initiated WhatsApp marketing must use a Meta-approved template. Personalization comes from the template’s placeholder mapping."
                : `Personalize with ${VARIABLES.map((x) => `{{${x}}}`).join(" ")}. An unsubscribe link is added automatically.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <Field label={v.channel === "whatsapp" ? "Approved WhatsApp template" : "Start from a template (optional)"} error={fields.template_id}>
              <NativeSelect value={v.template_id ?? ""} onChange={(e) => applyTemplate(e.target.value ? Number(e.target.value) : null)}>
                <option value="">{v.channel === "whatsapp" ? "— Choose a template —" : "— Blank —"}</option>
                {channelTemplates.map((t) => <option key={t.id} value={t.id}>{t.name}{t.channel === "whatsapp" ? ` · ${t.meta_status}` : ""}</option>)}
              </NativeSelect>
            </Field>
            {v.channel === "whatsapp" && channelTemplates.length === 0 && <Alert tone="info">No WhatsApp templates yet. <Link href="/templates/new?channel=whatsapp">Add one</Link> or sync from Meta.</Alert>}
            {v.channel === "whatsapp" && waTemplate && waTemplate.meta_status !== "APPROVED" && (
              <Alert tone="warning">This template is <strong>{waTemplate.meta_status}</strong> at Meta. Real campaigns can only use APPROVED templates.</Alert>
            )}
            {v.channel === "email" && (
              <>
                <Field label="Subject" error={fields.subject}><Input value={v.subject} onChange={(e) => set("subject", e.target.value)} maxLength={255} /></Field>
                <Tabs defaultValue={v.html_body ? "html" : "text"}>
                  <TabsList><TabsTrigger value="text">Plain text</TabsTrigger><TabsTrigger value="html">HTML</TabsTrigger></TabsList>
                  <TabsContent value="text"><Textarea rows={10} value={v.body} onChange={(e) => set("body", e.target.value)} /></TabsContent>
                  <TabsContent value="html"><Textarea rows={10} className="font-mono text-xs" value={v.html_body} onChange={(e) => set("html_body", e.target.value)} /></TabsContent>
                </Tabs>
              </>
            )}
          </CardContent>
        </Card>
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader><CardTitle>Preview</CardTitle><CardDescription>Sample customer data.</CardDescription></CardHeader>
            <CardContent>
              {v.channel === "email" ? <EmailPreview subject={v.subject} body={v.body} html={v.html_body} /> : <WhatsAppBubble text={waTemplate ? renderPositional(waTemplate.body, waTemplate.meta_param_mapping) : ""} header={waTemplate?.meta_template_name ?? undefined} hasImage={waTemplate?.header_type === "IMAGE"} />}
            </CardContent>
          </Card>
          {v.channel === "email" && (
            <AiAssistant channel="email" currentText={v.body} enabled={ai.enabled} configured={ai.configured} targets={[{ key: "subject", label: "Subject" }, { key: "body", label: "Body" }]} onUse={(t, text) => set(t as "subject" | "body", t === "subject" ? text.split("\n")[0] : text)} />
          )}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={() => router.push("/campaigns")}>Back</Button>
        <Button onClick={save} loading={busy}>{id ? "Save draft" : "Create draft"}</Button>
      </div>
    </div>
  );
}
