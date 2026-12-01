"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConfirmButton } from "@/components/app/confirm";
import { AiAssistant } from "@/components/ai/ai-assistant";
import { EmailPreview, WhatsAppBubble, renderPositional } from "./previews";
import { api, ClientApiError } from "@/lib/client/api";
import { VARIABLES } from "@/lib/personalize";

export type TemplateValues = {
  name: string;
  description: string;
  channel: "whatsapp" | "email";
  status: string;
  subject: string;
  body: string;
  html_body: string;
  meta_template_name: string;
  meta_language: string;
  meta_category: string;
  meta_param_mapping: string[];
};

const VAR_LABELS: Record<string, string> = { first_name: "First name", last_name: "Last name", full_name: "Full name", email: "Email", phone: "Phone", city: "City" };

export function TemplateEditor({ id, initial, metaStatus, ai }: { id?: number; initial: TemplateValues; metaStatus?: string; ai: { enabled: boolean; configured: boolean } }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof TemplateValues>(k: K, val: TemplateValues[K]) => setV((s) => ({ ...s, [k]: val }));
  const placeholders = useMemo(() => {
    let max = 0;
    for (const m of v.body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]));
    return max;
  }, [v.body]);
  const mapping = Array.from({ length: placeholders }, (_, i) => v.meta_param_mapping[i] ?? "first_name");

  async function save() {
    setBusy(true);
    setFields({});
    setError(null);
    try {
      const body = { ...v, meta_param_mapping: v.channel === "whatsapp" ? mapping : [] };
      const r = await api<{ id?: number }>(id ? `/api/templates/${id}` : "/api/templates", { method: id ? "PUT" : "POST", body });
      toast.success("Template saved");
      router.push(`/templates${id || r.id ? "" : ""}`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ClientApiError) setFields(e.fields ?? {});
      setBusy(false);
    }
  }
  function insertVar(name: string, target: "subject" | "body" | "html_body") {
    set(target, `${v[target]}{{${name}}}`);
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-6 lg:col-span-3">
        {error && <Alert tone="error">{error}</Alert>}
        <Card>
          <CardContent className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Template name" error={fields.name}><Input value={v.name} onChange={(e) => set("name", e.target.value)} maxLength={150} /></Field>
            <Field label="Channel">
              <NativeSelect value={v.channel} disabled={!!id} onChange={(e) => set("channel", e.target.value as "whatsapp" | "email")}>
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
              </NativeSelect>
            </Field>
            <Field label="Description" className="sm:col-span-2"><Input value={v.description} onChange={(e) => set("description", e.target.value)} maxLength={500} /></Field>
            <Field label="Status" hint="Only active templates can be chosen for new campaigns.">
              <NativeSelect value={v.status} onChange={(e) => set("status", e.target.value)}>
                <option value="active">Active</option>
                <option value="draft">Draft</option>
                <option value="archived">Archived</option>
              </NativeSelect>
            </Field>
          </CardContent>
        </Card>

        {v.channel === "email" ? (
          <Card>
            <CardHeader>
              <CardTitle>Email content</CardTitle>
              <CardDescription>Variables: {VARIABLES.map((x) => `{{${x}}}`).join(" ")} · fallback: {"{{first_name|there}}"} · {"{{unsubscribe_url}}"} optional (a footer link is always added).</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4">
              <Field label="Subject" error={fields.subject}>
                <Input value={v.subject} onChange={(e) => set("subject", e.target.value)} maxLength={255} />
              </Field>
              <div className="flex flex-wrap gap-1">{VARIABLES.map((x) => <Button key={x} size="sm" variant="secondary" type="button" onClick={() => insertVar(x, "body")}>+ {VAR_LABELS[x]}</Button>)}</div>
              <Tabs defaultValue={v.html_body ? "html" : "text"}>
                <TabsList><TabsTrigger value="text">Plain text</TabsTrigger><TabsTrigger value="html">HTML (optional)</TabsTrigger></TabsList>
                <TabsContent value="text">
                  <Field error={fields.body} hint="Used as the plain-text version, and as the email body when no HTML is provided.">
                    <Textarea rows={12} value={v.body} onChange={(e) => set("body", e.target.value)} />
                  </Field>
                </TabsContent>
                <TabsContent value="html">
                  <Field hint="Paste HTML from your email designer. Scripts are not executed in previews.">
                    <Textarea rows={12} className="font-mono text-xs" value={v.html_body} onChange={(e) => set("html_body", e.target.value)} />
                  </Field>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">Meta template {metaStatus && <Badge variant={metaStatus === "APPROVED" ? "success" : metaStatus === "REJECTED" ? "destructive" : "warning"}>{metaStatus.replace(/_/g, " ")}</Badge>}</CardTitle>
              <CardDescription>Create and submit the template in Meta WhatsApp Manager first. Then enter the exact name, language and body here and use “Sync from Meta” to fetch its approval status — it is never assumed.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-3">
              <Field label="Meta template name" error={fields.meta_template_name} className="sm:col-span-3" hint="Lowercase with underscores, exactly as in WhatsApp Manager, e.g. weekend_offer">
                <Input value={v.meta_template_name} onChange={(e) => set("meta_template_name", e.target.value.toLowerCase())} maxLength={512} />
              </Field>
              <Field label="Language code" error={fields.meta_language}><Input value={v.meta_language} onChange={(e) => set("meta_language", e.target.value)} placeholder="en_US" /></Field>
              <Field label="Category">
                <NativeSelect value={v.meta_category} onChange={(e) => set("meta_category", e.target.value)}>
                  <option value="MARKETING">Marketing</option>
                  <option value="UTILITY">Utility</option>
                  <option value="AUTHENTICATION">Authentication</option>
                </NativeSelect>
              </Field>
              <Field label="Template body" error={fields.body} className="sm:col-span-3" hint="Paste the approved body text, with Meta placeholders {{1}}, {{2}}…">
                <Textarea rows={7} value={v.body} onChange={(e) => set("body", e.target.value)} />
              </Field>
              {placeholders > 0 && (
                <div className="grid gap-2 sm:col-span-3">
                  <p className="text-sm font-medium">Fill each placeholder with</p>
                  {mapping.map((m, i) => (
                    <div key={i} className="grid grid-cols-[60px_1fr] items-center gap-2">
                      <code className="text-sm">{`{{${i + 1}}}`}</code>
                      <NativeSelect value={m} onChange={(e) => { const next = [...mapping]; next[i] = e.target.value; set("meta_param_mapping", next); }}>
                        {VARIABLES.map((x) => <option key={x} value={x}>{VAR_LABELS[x]}</option>)}
                      </NativeSelect>
                    </div>
                  ))}
                  {fields.meta_param_mapping && <p className="text-xs text-destructive">{fields.meta_param_mapping}</p>}
                </div>
              )}
            </CardContent>
          </Card>
        )}
        <div className="flex justify-between gap-2">
          {id ? (
            <ConfirmButton
              title="Delete template?"
              description="Templates used by campaigns are archived instead of deleted."
              confirmLabel="Delete"
              destructive
              onConfirm={async () => {
                try {
                  const r = await api<{ archived: boolean }>(`/api/templates/${id}`, { method: "DELETE" });
                  toast.success(r.archived ? "Template archived (used by campaigns)" : "Template deleted");
                  router.push("/templates");
                  router.refresh();
                } catch (e) {
                  toast.error((e as Error).message);
                }
              }}
              trigger={(open) => <Button variant="outline" onClick={open}><Trash2 /> Delete</Button>}
            />
          ) : <span />}
          <Button onClick={save} loading={busy}>Save template</Button>
        </div>
      </div>
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardHeader><CardTitle>Preview</CardTitle><CardDescription>With sample customer “Ahmed Khan, Lahore”.</CardDescription></CardHeader>
          <CardContent>
            {v.channel === "email" ? <EmailPreview subject={v.subject} body={v.body} html={v.html_body} /> : <WhatsAppBubble text={renderPositional(v.body, mapping)} />}
          </CardContent>
        </Card>
        <AiAssistant
          channel={v.channel}
          currentText={v.body}
          enabled={ai.enabled}
          configured={ai.configured}
          targets={v.channel === "email" ? [{ key: "subject", label: "Subject" }, { key: "body", label: "Body" }] : [{ key: "body", label: "Body draft" }]}
          onUse={(t, text) => set(t as "subject" | "body", t === "subject" ? text.split("\n")[0] : text)}
        />
        {v.channel === "whatsapp" && <Alert tone="info">AI drafts for WhatsApp must still be submitted to Meta for approval before they can be sent as marketing templates.</Alert>}
      </div>
    </div>
  );
}
