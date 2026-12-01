"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Trash2, Users, MessageCircle, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { ConfirmButton } from "@/components/app/confirm";
import { api, ClientApiError } from "@/lib/client/api";

export type Filters = {
  search: string;
  tagIds: number[];
  tagMode: "any" | "all";
  excludeTagIds: number[];
  countries: string[];
  cities: string[];
  statuses: string[];
  whatsappConsent: string;
  emailConsent: string;
  hasEmail: string;
  hasWhatsapp: string;
  importIds: number[];
  sources: string[];
  createdFrom?: string;
  createdTo?: string;
  rules: { field: string; op: string; value: string }[];
};

const STATUSES = [["lead", "Lead"], ["active", "Active"], ["inactive", "Inactive"], ["vip", "VIP"], ["do_not_contact", "Do not contact"]];
const RULE_FIELDS = [["first_name", "First name"], ["last_name", "Last name"], ["full_name", "Full name"], ["email", "Email"], ["phone", "Phone"], ["whatsapp_number", "WhatsApp number"], ["city", "City"], ["country", "Country code"]];
const RULE_OPS = [["contains", "contains"], ["not_contains", "does not contain"], ["equals", "equals"], ["not_equals", "does not equal"], ["starts_with", "starts with"], ["is_empty", "is empty"], ["is_not_empty", "is not empty"]];

function toggle<T>(list: T[], v: T) {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
}

export function SegmentEditor(props: {
  id?: number;
  initial: { name: string; description: string; filters: Filters };
  tags: { id: number; name: string }[];
  countries: { code: string; name: string }[];
  cities: string[];
  imports: { id: number; file_name: string }[];
}) {
  const router = useRouter();
  const [name, setName] = useState(props.initial.name);
  const [description, setDescription] = useState(props.initial.description);
  const [f, setF] = useState<Filters>(props.initial.filters);
  const [count, setCount] = useState<{ total: number; whatsappEligible: number; emailEligible: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF((s) => ({ ...s, [k]: v }));

  useEffect(() => {
    const t = setTimeout(async () => {
      try {
        setCount(await api("/api/segments/count", { body: { filters: { ...f, createdFrom: f.createdFrom || "", createdTo: f.createdTo || "" } } }));
      } catch {
        setCount(null);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [f]);

  async function save() {
    setBusy(true);
    setFields({});
    setError(null);
    try {
      const body = { name, description, filters: { ...f, createdFrom: f.createdFrom || "", createdTo: f.createdTo || "" } };
      const res = await api<{ id?: number }>(props.id ? `/api/segments/${props.id}` : "/api/segments", { method: props.id ? "PUT" : "POST", body });
      toast.success("Segment saved");
      router.push(`/segments`);
      router.refresh();
      void res;
    } catch (e) {
      setError((e as Error).message);
      if (e instanceof ClientApiError) setFields(e.fields ?? {});
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {error && <Alert tone="error">{error}</Alert>}
        <Card>
          <CardContent className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="Segment name" error={fields.name}>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Lahore VIPs with WhatsApp consent" maxLength={150} />
            </Field>
            <Field label="Description">
              <Textarea rows={1} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
            </Field>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Who is in this segment?</CardTitle><CardDescription>All conditions must match.</CardDescription></CardHeader>
          <CardContent className="grid gap-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="WhatsApp consent">
                <NativeSelect value={f.whatsappConsent} onChange={(e) => set("whatsappConsent", e.target.value)}>
                  <option value="any">Any</option>
                  <option value="granted">Has consent</option>
                  <option value="not_granted">No consent</option>
                </NativeSelect>
              </Field>
              <Field label="Email consent">
                <NativeSelect value={f.emailConsent} onChange={(e) => set("emailConsent", e.target.value)}>
                  <option value="any">Any</option>
                  <option value="granted">Has consent</option>
                  <option value="not_granted">No consent</option>
                </NativeSelect>
              </Field>
            </div>
            <div>
              <p className="mb-2 text-sm font-medium">Customer status</p>
              <div className="flex flex-wrap gap-3">
                {STATUSES.map(([v, l]) => (
                  <Label key={v} className="font-normal"><Checkbox checked={f.statuses.includes(v)} onChange={() => set("statuses", toggle(f.statuses, v))} /> {l}</Label>
                ))}
              </div>
            </div>
            {props.tags.length > 0 && (
              <div className="grid gap-3">
                <div className="flex items-center gap-3">
                  <p className="text-sm font-medium">Tags</p>
                  <NativeSelect className="h-7 w-auto text-xs" value={f.tagMode} onChange={(e) => set("tagMode", e.target.value as "any" | "all")}>
                    <option value="any">has any of</option>
                    <option value="all">has all of</option>
                  </NativeSelect>
                </div>
                <div className="flex flex-wrap gap-2">
                  {props.tags.map((t) => (
                    <button key={t.id} type="button" onClick={() => set("tagIds", toggle(f.tagIds, t.id))} className={`rounded-full border px-3 py-1 text-xs ${f.tagIds.includes(t.id) ? "border-primary bg-primary/10 text-primary" : "hover:bg-accent"}`}>{t.name}</button>
                  ))}
                </div>
                <p className="text-sm font-medium">Exclude tags</p>
                <div className="flex flex-wrap gap-2">
                  {props.tags.map((t) => (
                    <button key={t.id} type="button" onClick={() => set("excludeTagIds", toggle(f.excludeTagIds, t.id))} className={`rounded-full border px-3 py-1 text-xs ${f.excludeTagIds.includes(t.id) ? "border-destructive bg-destructive/10 text-destructive" : "hover:bg-accent"}`}>{t.name}</button>
                  ))}
                </div>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Countries" hint="Hold Ctrl/Cmd to choose several.">
                <select multiple className="h-28 rounded-md border border-input bg-card p-1 text-sm" value={f.countries} onChange={(e) => set("countries", Array.from(e.target.selectedOptions).map((o) => o.value))}>
                  {props.countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                </select>
              </Field>
              <Field label="Cities" hint="Hold Ctrl/Cmd to choose several.">
                <select multiple className="h-28 rounded-md border border-input bg-card p-1 text-sm" value={f.cities} onChange={(e) => set("cities", Array.from(e.target.selectedOptions).map((o) => o.value))}>
                  {props.cities.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
              <Field label="Import source">
                <select multiple className="h-28 rounded-md border border-input bg-card p-1 text-sm" value={f.importIds.map(String)} onChange={(e) => set("importIds", Array.from(e.target.selectedOptions).map((o) => Number(o.value)))}>
                  {props.imports.map((i) => <option key={i.id} value={i.id}>#{i.id} {i.file_name}</option>)}
                </select>
              </Field>
              <div className="grid gap-4">
                <Field label="Added from"><Input type="date" value={f.createdFrom ?? ""} onChange={(e) => set("createdFrom", e.target.value)} /></Field>
                <Field label="Added to"><Input type="date" value={f.createdTo ?? ""} onChange={(e) => set("createdTo", e.target.value)} /></Field>
              </div>
            </div>
            <div className="grid gap-2">
              <p className="text-sm font-medium">Custom filters</p>
              {f.rules.map((r, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2">
                  <NativeSelect value={r.field} onChange={(e) => set("rules", f.rules.map((x, j) => (j === i ? { ...x, field: e.target.value } : x)))}>
                    {RULE_FIELDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </NativeSelect>
                  <NativeSelect value={r.op} onChange={(e) => set("rules", f.rules.map((x, j) => (j === i ? { ...x, op: e.target.value } : x)))}>
                    {RULE_OPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </NativeSelect>
                  <Input value={r.value} disabled={r.op === "is_empty" || r.op === "is_not_empty"} onChange={(e) => set("rules", f.rules.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                  <Button variant="ghost" size="icon" onClick={() => set("rules", f.rules.filter((_, j) => j !== i))} aria-label="Remove filter"><Trash2 /></Button>
                </div>
              ))}
              <div><Button variant="outline" size="sm" onClick={() => set("rules", [...f.rules, { field: "city", op: "contains", value: "" }])}><Plus /> Add filter</Button></div>
            </div>
          </CardContent>
        </Card>
      </div>
      <div className="space-y-4">
        <Card className="lg:sticky lg:top-20">
          <CardHeader><CardTitle>Customer count</CardTitle><CardDescription>Updates as you change filters.</CardDescription></CardHeader>
          <CardContent className="grid gap-3">
            <div className="flex items-center justify-between rounded-lg border p-3"><span className="flex items-center gap-2 text-sm"><Users className="size-4" /> Matching</span><span className="text-xl font-semibold tabular-nums">{count ? count.total.toLocaleString() : "…"}</span></div>
            <div className="flex items-center justify-between rounded-lg border p-3"><span className="flex items-center gap-2 text-sm"><MessageCircle className="size-4" /> WhatsApp eligible</span><span className="font-semibold tabular-nums">{count ? count.whatsappEligible.toLocaleString() : "…"}</span></div>
            <div className="flex items-center justify-between rounded-lg border p-3"><span className="flex items-center gap-2 text-sm"><Mail className="size-4" /> Email eligible</span><span className="font-semibold tabular-nums">{count ? count.emailEligible.toLocaleString() : "…"}</span></div>
            <p className="text-xs text-muted-foreground">Eligible = consent given, not opted out, not suppressed, and not marked Do not contact.</p>
            <div className="flex gap-2 pt-2">
              {props.id && (
                <ConfirmButton
                  title="Delete segment?"
                  description="Campaigns already launched keep their recipient list."
                  confirmLabel="Delete"
                  destructive
                  onConfirm={async () => {
                    try {
                      await api(`/api/segments/${props.id}`, { method: "DELETE" });
                      toast.success("Segment deleted");
                      router.push("/segments");
                      router.refresh();
                    } catch (e) {
                      toast.error((e as Error).message);
                    }
                  }}
                  trigger={(open) => <Button variant="outline" onClick={open}><Trash2 /></Button>}
                />
              )}
              <Button className="flex-1" onClick={save} loading={busy}>Save segment</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
