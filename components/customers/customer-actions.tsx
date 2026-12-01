"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { MoreHorizontal, ShieldCheck, ShieldOff, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, Input, NativeSelect, Textarea } from "@/components/ui/input";
import { ConfirmButton } from "@/components/app/confirm";
import { api, ClientApiError } from "@/lib/client/api";

export function CustomerActions(p: { id: number; canEdit: boolean; canDelete: boolean; whatsappOptedOut: boolean; emailUnsubscribed: boolean; hasWhatsapp: boolean; hasEmail: boolean }) {
  const router = useRouter();
  const [consentOpen, setConsentOpen] = useState(false);
  const [channel, setChannel] = useState<"whatsapp" | "email">(p.whatsappOptedOut ? "whatsapp" : "email");
  const [source, setSource] = useState("");
  const [evidence, setEvidence] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function optOut(ch: "whatsapp" | "email") {
    try {
      await api(`/api/customers/${p.id}/consent`, { body: { action: "opt_out", channel: ch, source: "Recorded by administrator" } });
      toast.success(`${ch === "whatsapp" ? "WhatsApp" : "Email"} opt-out recorded`);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  async function recordConsent() {
    setBusy(true);
    setFields({});
    try {
      await api(`/api/customers/${p.id}/consent`, { body: { action: "record_consent", channel, source, evidence } });
      toast.success("New consent recorded");
      setConsentOpen(false);
      router.refresh();
    } catch (e) {
      if (e instanceof ClientApiError) setFields(e.fields ?? {});
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!p.canEdit && !p.canDelete) return null;
  return (
    <>
      <ConfirmButton
        title="Delete this customer?"
        description="The customer, their notes, tags and consent records are removed permanently. Campaign statistics keep anonymous counts."
        confirmLabel="Delete customer"
        destructive
        onConfirm={async () => {
          try {
            await api(`/api/customers/${p.id}`, { method: "DELETE" });
            toast.success("Customer deleted");
            router.push("/customers");
            router.refresh();
          } catch (e) {
            toast.error((e as Error).message);
          }
        }}
        trigger={(openDelete) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label="More actions"><MoreHorizontal /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {p.canEdit && (
                <>
                  <DropdownMenuItem onSelect={() => setConsentOpen(true)}><ShieldCheck /> Record new consent…</DropdownMenuItem>
                  {p.hasWhatsapp && !p.whatsappOptedOut && <DropdownMenuItem onSelect={() => optOut("whatsapp")}><ShieldOff /> Opt out of WhatsApp</DropdownMenuItem>}
                  {p.hasEmail && !p.emailUnsubscribed && <DropdownMenuItem onSelect={() => optOut("email")}><ShieldOff /> Unsubscribe from email</DropdownMenuItem>}
                </>
              )}
              {p.canDelete && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={openDelete}><Trash2 /> Delete customer</DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      />
      <Dialog open={consentOpen} onOpenChange={setConsentOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record new consent</DialogTitle>
            <DialogDescription>Use this only when the customer has freshly agreed to receive marketing — for example after previously opting out. This clears the opt-out and suppression for the channel.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Channel">
              <NativeSelect value={channel} onChange={(e) => setChannel(e.target.value as "whatsapp" | "email")}>
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
              </NativeSelect>
            </Field>
            <Field label="Where did consent come from?" error={fields.source}>
              <Input value={source} onChange={(e) => setSource(e.target.value)} placeholder="e.g. Signed in-store form" />
            </Field>
            <Field label="Evidence" error={fields.evidence}>
              <Textarea value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="e.g. Form #1043 dated 1 Dec 2026" rows={2} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConsentOpen(false)}>Cancel</Button>
            <Button onClick={recordConsent} loading={busy}>Record consent</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function NoteForm({ id }: { id: number }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!body.trim()) return;
        setBusy(true);
        try {
          await api(`/api/customers/${id}/notes`, { body: { body } });
          setBody("");
          router.refresh();
        } catch (err) {
          toast.error((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Add a note about this customer…" rows={2} maxLength={5000} />
      <div className="flex justify-end">
        <Button size="sm" type="submit" loading={busy} disabled={!body.trim()}>Add note</Button>
      </div>
    </form>
  );
}
