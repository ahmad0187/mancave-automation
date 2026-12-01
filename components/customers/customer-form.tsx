"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, Input, Label, NativeSelect, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Hint } from "@/components/ui/tooltip";
import { api, ClientApiError } from "@/lib/client/api";

import type { CustomerFormValues } from "./defaults";

export function CustomerForm({ id, initial, countries, optedOut }: { id?: number; initial: CustomerFormValues; countries: { code: string; name: string }[]; optedOut?: { whatsapp: boolean; email: boolean } }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [tagText, setTagText] = useState(initial.tags.join(", "));
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof CustomerFormValues>(k: K, val: CustomerFormValues[K]) => setV((s) => ({ ...s, [k]: val }));
  const grantingNew = (v.whatsapp_consent === "granted" && initial.whatsapp_consent !== "granted") || (v.email_consent === "granted" && initial.email_consent !== "granted");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFields({});
    setError(null);
    const body = { ...v, tags: tagText.split(",").map((t) => t.trim()).filter(Boolean) };
    try {
      const res = await api<{ id?: number }>(id ? `/api/customers/${id}` : "/api/customers", { method: id ? "PUT" : "POST", body });
      toast.success(id ? "Customer updated" : "Customer added");
      router.push(`/customers/${id ?? res.id}`);
      router.refresh();
    } catch (err) {
      if (err instanceof ClientApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else setError("Could not save the customer.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        {error && <Alert tone="error">{error}</Alert>}
        <Card>
          <CardHeader>
            <CardTitle>Contact details</CardTitle>
            <CardDescription>Phone numbers are stored in international E.164 format (e.g. +923001234567).</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label="First name" error={fields.first_name}>
              <Input value={v.first_name} onChange={(e) => set("first_name", e.target.value)} maxLength={100} />
            </Field>
            <Field label="Last name" error={fields.last_name}>
              <Input value={v.last_name} onChange={(e) => set("last_name", e.target.value)} maxLength={100} />
            </Field>
            <Field label="Email" error={fields.email}>
              <Input type="email" value={v.email} onChange={(e) => set("email", e.target.value)} maxLength={254} />
            </Field>
            <Field label="Phone" hint="Local numbers use the country below to add the country code." error={fields.phone}>
              <Input type="tel" value={v.phone} onChange={(e) => set("phone", e.target.value)} maxLength={40} />
            </Field>
            <div className="sm:col-span-2">
              <Label>
                <Checkbox checked={v.whatsapp_same_as_phone} onChange={(e) => set("whatsapp_same_as_phone", e.target.checked)} />
                WhatsApp number is the same as phone
              </Label>
            </div>
            {!v.whatsapp_same_as_phone && (
              <Field label="WhatsApp number" error={fields.whatsapp_number}>
                <Input type="tel" value={v.whatsapp_number} onChange={(e) => set("whatsapp_number", e.target.value)} maxLength={40} />
              </Field>
            )}
            <Field label="Country" error={fields.country}>
              <NativeSelect value={v.country} onChange={(e) => set("country", e.target.value)}>
                <option value="">— Not set —</option>
                {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
              </NativeSelect>
            </Field>
            <Field label="City" error={fields.city}>
              <Input value={v.city} onChange={(e) => set("city", e.target.value)} maxLength={120} />
            </Field>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Marketing consent <Hint label="Consent is stored separately per channel. Having a phone number or email is never treated as consent." />
            </CardTitle>
            <CardDescription>Only customers who explicitly agreed can receive marketing on that channel.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field label="WhatsApp marketing" error={fields.whatsapp_consent} hint={optedOut?.whatsapp ? "Customer opted out. Use “Record new consent” on their page to re-enable." : undefined}>
              <NativeSelect value={v.whatsapp_consent} onChange={(e) => set("whatsapp_consent", e.target.value)} disabled={optedOut?.whatsapp}>
                <option value="unknown">No consent recorded</option>
                <option value="granted">Consent given</option>
                <option value="revoked">Consent withdrawn</option>
              </NativeSelect>
            </Field>
            <Field label="Email marketing" error={fields.email_consent} hint={optedOut?.email ? "Customer unsubscribed. Use “Record new consent” on their page to re-enable." : undefined}>
              <NativeSelect value={v.email_consent} onChange={(e) => set("email_consent", e.target.value)} disabled={optedOut?.email}>
                <option value="unknown">No consent recorded</option>
                <option value="granted">Consent given</option>
                <option value="revoked">Consent withdrawn</option>
              </NativeSelect>
            </Field>
            {grantingNew && (
              <>
                <Field label="Consent source" className="sm:col-span-2" hint="Where and how the customer agreed, e.g. “In-store signup sheet, DHA branch”." error={fields.consent_source}>
                  <Input value={v.consent_source} onChange={(e) => set("consent_source", e.target.value)} maxLength={255} />
                </Field>
                <Field label="Evidence (optional)" className="sm:col-span-2" hint="Reference to the form, message, or record that proves consent.">
                  <Textarea value={v.consent_evidence} onChange={(e) => set("consent_evidence", e.target.value)} maxLength={1000} rows={2} />
                </Field>
              </>
            )}
          </CardContent>
        </Card>
      </div>
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Organisation</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            <Field label="Customer status">
              <NativeSelect value={v.status} onChange={(e) => set("status", e.target.value)}>
                <option value="lead">Lead</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="vip">VIP</option>
                <option value="do_not_contact">Do not contact</option>
              </NativeSelect>
            </Field>
            <Field label="Tags" hint="Separate with commas, e.g. VIP, Beard club">
              <Input value={tagText} onChange={(e) => setTagText(e.target.value)} />
            </Field>
          </CardContent>
        </Card>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => router.back()} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy} className="flex-1">
            {id ? "Save changes" : "Add customer"}
          </Button>
        </div>
      </div>
    </form>
  );
}
