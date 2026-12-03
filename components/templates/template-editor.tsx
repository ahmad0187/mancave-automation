"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ImagePlus, RefreshCw, Send, Trash2, X } from "lucide-react";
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
import { WHATSAPP_EXAMPLES, toMetaName } from "@/lib/template-examples";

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
  header_type: "NONE" | "IMAGE";
  header_media_id: number | null;
};

const VAR_LABELS: Record<string, string> = { first_name: "First name", last_name: "Last name", full_name: "Full name", email: "Email", phone: "Phone", city: "City" };

export function TemplateEditor({ id, initial, metaStatus, initialImageUrl, ai }: { id?: number; initial: TemplateValues; metaStatus?: string; initialImageUrl?: string; ai: { enabled: boolean; configured: boolean } }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<false | "save" | "submit" | "refresh">(false);
  const [metaNameTouched, setMetaNameTouched] = useState(!!initial.meta_template_name);
  const [imageUrl, setImageUrl] = useState<string | undefined>(initialImageUrl);
  const [uploading, setUploading] = useState(false);
  const live = ["APPROVED", "PENDING", "IN_APPEAL"].includes(metaStatus ?? "");
  const set = <K extends keyof TemplateValues>(k: K, val: TemplateValues[K]) => setV((s) => ({ ...s, [k]: val }));
  const placeholders = useMemo(() => {
    let max = 0;
    for (const m of v.body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) max = Math.max(max, Number(m[1]));
    return max;
  }, [v.body]);
  const mapping = Array.from({ length: placeholders }, (_, i) => v.meta_param_mapping[i] ?? "first_name");

  async function save(submit = false) {
    setBusy(submit ? "submit" : "save");
    setFields({});
    setError(null);
    let savedId = id;
    try {
      const body = { ...v, meta_param_mapping: v.channel === "whatsapp" ? mapping : [] };
      const r = await api<{ id?: number }>(id ? `/api/templates/${id}` : "/api/templates", { method: id ? "PUT" : "POST", body });
      savedId = id ?? r.id;
      if (!submit) {
        toast.success("Template saved");
        router.push("/templates");
        router.refresh();
        return;
      }
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ClientApiError) setFields(e.fields ?? {});
      setBusy(false);
      return;
    }
    try {
      const r = await api<{ status: string; message: string }>(`/api/templates/${savedId}/submit`, { method: "POST" });
      toast.success(r.message);
      router.push("/templates");
      router.refresh();
    } catch (e) {
      // The template is saved; stay on it so the problem can be fixed and re-submitted.
      setError(`Saved, but not submitted: ${(e as Error).message}`);
      if (!id && savedId) router.replace(`/templates/${savedId}`);
      router.refresh();
      setBusy(false);
    }
  }
  async function refreshStatus() {
    setBusy("refresh");
    try {
      const r = await api<{ status: string; reason?: string }>(`/api/templates/${id}/refresh`, { method: "POST" });
      const label = r.status.replace(/_/g, " ").toLowerCase();
      if (r.status === "REJECTED") toast.error(`Rejected by Meta${r.reason ? `: ${r.reason.replace(/_/g, " ").toLowerCase()}` : ""}. Edit the text and submit again.`);
      else toast.success(`Meta status: ${label}`);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function uploadImage(file: File) {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const r = await api<{ id: number; url: string }>("/api/media", { method: "POST", form });
      setV((s) => ({ ...s, header_type: "IMAGE", header_media_id: r.id }));
      setImageUrl(r.url);
      toast.success(live ? "Image uploaded. Save the template — approved templates can change their image without re-approval." : "Image uploaded");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  }
  function applyExample(key: string) {
    const ex = WHATSAPP_EXAMPLES.find((x) => x.key === key);
    if (!ex) return;
    setV((s) => ({ ...s, name: ex.name, body: ex.body, meta_template_name: ex.meta_template_name, meta_category: ex.meta_category, meta_param_mapping: ex.meta_param_mapping }));
    setMetaNameTouched(true);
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
            <Field label="Template name" error={fields.name}>
              <Input
                value={v.name}
                maxLength={150}
                onChange={(e) => {
                  const name = e.target.value;
                  setV((s) => ({ ...s, name, ...(v.channel === "whatsapp" && !id && !metaNameTouched ? { meta_template_name: toMetaName(name) } : {}) }));
                }}
              />
            </Field>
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

        {v.channel === "whatsapp" && !id && (
          <Card>
            <CardHeader>
              <CardTitle>Start from an example</CardTitle>
              <CardDescription>Ready-made Man Cave messages. Pick one, change the offer details to your real promotion, then submit.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {WHATSAPP_EXAMPLES.map((ex) => (
                <Button key={ex.key} type="button" size="sm" variant={v.meta_template_name === ex.meta_template_name ? "default" : "secondary"} onClick={() => applyExample(ex.key)}>
                  {ex.label}
                </Button>
              ))}
            </CardContent>
          </Card>
        )}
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
              <CardTitle className="flex items-center gap-2">WhatsApp message {metaStatus && <Badge variant={metaStatus === "APPROVED" ? "success" : metaStatus === "REJECTED" ? "destructive" : "warning"}>{metaStatus.replace(/_/g, " ")}</Badge>}</CardTitle>
              <CardDescription>
                Write the message here and click <strong>Save &amp; submit to Meta</strong>. WhatsApp requires Meta to approve business messages before they can be sent; approval usually takes minutes and the status updates here automatically.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-3">
              <Field label="Meta template name" error={fields.meta_template_name} className="sm:col-span-3" hint="Filled in from the template name. Lowercase letters, numbers and underscores; must be unique at Meta.">
                <Input value={v.meta_template_name} onChange={(e) => { setMetaNameTouched(true); set("meta_template_name", e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_")); }} maxLength={512} />
              </Field>
              <Field label="Language code" error={fields.meta_language}><Input value={v.meta_language} onChange={(e) => set("meta_language", e.target.value)} placeholder="en_US" /></Field>
              <Field label="Category">
                <NativeSelect value={v.meta_category} onChange={(e) => set("meta_category", e.target.value)}>
                  <option value="MARKETING">Marketing</option>
                  <option value="UTILITY">Utility</option>
                  <option value="AUTHENTICATION">Authentication</option>
                </NativeSelect>
              </Field>
              <Field
                label="Image (optional)"
                error={fields.header_media_id}
                className="sm:col-span-3"
                hint="Shown above the message. JPG or PNG, max 5 MB. Adding or removing the image needs Meta approval again; swapping it for another image later does not."
              >
                <div className="flex flex-wrap items-center gap-3">
                  {imageUrl && v.header_type === "IMAGE" && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={imageUrl} alt="Header" className="h-20 w-32 rounded-md border object-cover" />
                  )}
                  <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-md border bg-card px-3 text-sm shadow-xs hover:bg-accent">
                    <ImagePlus className="size-4" />
                    {uploading ? "Uploading…" : v.header_type === "IMAGE" && imageUrl ? "Change image" : "Add image"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png"
                      className="hidden"
                      disabled={uploading}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        e.target.value = "";
                        if (f) void uploadImage(f);
                      }}
                    />
                  </label>
                  {v.header_type === "IMAGE" && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => { setV((s) => ({ ...s, header_type: "NONE", header_media_id: null })); setImageUrl(undefined); }}>
                      <X /> Remove image
                    </Button>
                  )}
                </div>
              </Field>
              <Field label="Message text" error={fields.body} className="sm:col-span-3" hint="Use {{1}}, {{2}}… for personal details (choose the field below). Don't start or end the text with a placeholder. Max 1024 characters.">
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
          <div className="flex flex-wrap justify-end gap-2">
            {v.channel === "whatsapp" && id && metaStatus && metaStatus !== "NOT_SUBMITTED" && (
              <Button variant="outline" onClick={refreshStatus} loading={busy === "refresh"} disabled={!!busy && busy !== "refresh"}><RefreshCw /> Check approval status</Button>
            )}
            <Button variant={v.channel === "whatsapp" && !live ? "outline" : "default"} onClick={() => save(false)} loading={busy === "save"} disabled={!!busy && busy !== "save"}>Save{v.channel === "whatsapp" && !live ? " draft" : " template"}</Button>
            {v.channel === "whatsapp" && !live && (
              <Button onClick={() => save(true)} loading={busy === "submit"} disabled={!!busy && busy !== "submit"}><Send /> Save &amp; submit to Meta</Button>
            )}
          </div>
        </div>
      </div>
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardHeader><CardTitle>Preview</CardTitle><CardDescription>With sample customer “Ahmed Khan, Lahore”.</CardDescription></CardHeader>
          <CardContent>
            {v.channel === "email" ? <EmailPreview subject={v.subject} body={v.body} html={v.html_body} /> : <WhatsAppBubble text={renderPositional(v.body, mapping)} imageUrl={v.header_type === "IMAGE" ? imageUrl : undefined} hasImage={v.header_type === "IMAGE"} />}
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
