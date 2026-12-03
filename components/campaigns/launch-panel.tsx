"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Rocket, Send, Users, CheckCircle2, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, Input, Label } from "@/components/ui/input";
import { Alert, Skeleton } from "@/components/ui/misc";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChannelBadge } from "@/components/status";
import { WhatsAppBubble } from "@/components/templates/previews";
import { api } from "@/lib/client/api";

type Audience = { selected: number; eligible: number; excluded: number; reasons: { reason: string; count: number }[]; check: { ok: boolean; problems: string[]; warnings: string[]; simulated: boolean } };
type Preview = { channel: "email"; subject: string; html: string; text: string } | { channel: "whatsapp"; text: string; templateName: string | null; headerImageUrl?: string };

export function LaunchPanel({ id, name, channel, canLaunch, testTo, timezone, version }: { id: number; name: string; channel: "whatsapp" | "email"; canLaunch: boolean; testTo: string; timezone: string; version: string }) {
  const router = useRouter();
  const [aud, setAud] = useState<Audience | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [to, setTo] = useState(testTo);
  const [testing, setTesting] = useState(false);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"now" | "schedule">("now");
  const [when, setWhen] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api<Audience>(`/api/campaigns/${id}/audience`), api<Preview>(`/api/campaigns/${id}/preview`)])
      .then(([a, p]) => {
        if (cancelled) return;
        setAud(a);
        setPreview(p);
      })
      .catch((e) => toast.error((e as Error).message));
    return () => {
      cancelled = true;
    };
  }, [id, version]);

  async function sendTest() {
    setTesting(true);
    try {
      const r = await api<{ message: string; simulated: boolean }>(`/api/campaigns/${id}/test`, { body: { to } });
      if (r.simulated) toast.warning(r.message);
      else toast.success(r.message);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setTesting(false);
    }
  }
  async function launch() {
    setLaunching(true);
    try {
      const r = await api<{ eligible: number; status: string; simulated: boolean }>(`/api/campaigns/${id}/launch`, { body: { mode, scheduledLocal: mode === "schedule" ? when : undefined, confirm: true } });
      toast.success(`${r.status === "scheduled" ? "Scheduled" : "Queued"} for ${r.eligible.toLocaleString()} recipient(s)${r.simulated ? " (simulation)" : ""}`);
      setOpen(false);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLaunching(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><Users className="size-4" /> Recipients</CardTitle><CardDescription>Based on the saved draft. Save after editing to refresh.</CardDescription></CardHeader>
        <CardContent className="grid gap-3">
          {!aud ? (
            <Skeleton className="h-24" />
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border p-2"><div className="text-lg font-semibold tabular-nums">{aud.selected.toLocaleString()}</div><div className="text-xs text-muted-foreground">selected</div></div>
                <div className="rounded-lg border border-success/40 bg-success/5 p-2"><div className="text-lg font-semibold tabular-nums">{aud.eligible.toLocaleString()}</div><div className="text-xs text-muted-foreground">eligible</div></div>
                <div className="rounded-lg border p-2"><div className="text-lg font-semibold tabular-nums">{aud.excluded.toLocaleString()}</div><div className="text-xs text-muted-foreground">excluded</div></div>
              </div>
              {aud.reasons.length > 0 && (
                <ul className="space-y-1 text-xs text-muted-foreground">
                  {aud.reasons.map((r) => <li key={r.reason} className="flex justify-between"><span>{r.reason}</span><span className="tabular-nums">{r.count.toLocaleString()}</span></li>)}
                </ul>
              )}
              {aud.check.problems.map((p) => <Alert key={p} tone="error">{p}</Alert>)}
              {aud.check.warnings.map((w) => <Alert key={w} tone="warning">{w}</Alert>)}
            </>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><Send className="size-4" /> Send a test</CardTitle><CardDescription>Sends one message with sample data to you only.</CardDescription></CardHeader>
        <CardContent className="flex gap-2">
          <Input value={to} onChange={(e) => setTo(e.target.value)} placeholder={channel === "email" ? "you@example.com" : "+923001234567"} />
          <Button variant="outline" onClick={sendTest} loading={testing} disabled={!to.trim()}>Send test</Button>
        </CardContent>
      </Card>
      {canLaunch ? (
        <Button size="lg" className="w-full" onClick={() => { setConfirm(false); setOpen(true); }} disabled={!aud || !aud.check.ok || aud.eligible === 0}>
          <Rocket /> Review & launch
        </Button>
      ) : (
        <Alert tone="info">Only administrators can launch campaigns.</Alert>
      )}

      <Dialog open={open} onOpenChange={(o) => !launching && setOpen(o)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Confirm campaign launch</DialogTitle>
            <DialogDescription>Please check everything carefully. Messages cannot be recalled once sent.</DialogDescription>
          </DialogHeader>
          {aud && (
            <div className="grid gap-4">
              <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                <div><dt className="text-muted-foreground">Campaign</dt><dd className="font-medium">{name}</dd></div>
                <div><dt className="text-muted-foreground">Channel</dt><dd><ChannelBadge channel={channel} /></dd></div>
                <div><dt className="text-muted-foreground">Selected</dt><dd className="font-medium tabular-nums">{aud.selected.toLocaleString()}</dd></div>
                <div><dt className="text-muted-foreground">Eligible (will receive)</dt><dd className="flex items-center gap-1 font-medium tabular-nums text-success"><CheckCircle2 className="size-4" />{aud.eligible.toLocaleString()}</dd></div>
                <div><dt className="text-muted-foreground">Excluded</dt><dd className="flex items-center gap-1 font-medium tabular-nums"><Ban className="size-4" />{aud.excluded.toLocaleString()}</dd></div>
              </dl>
              {aud.check.simulated && <Alert tone="warning" title="Simulation mode">Provider credentials are missing, so nothing will actually be sent. Results will be labelled “simulated”.</Alert>}
              <div className="grid gap-2">
                <p className="text-sm font-medium">When</p>
                <div className="flex flex-wrap gap-4">
                  <Label className="font-normal"><input type="radio" checked={mode === "now"} onChange={() => setMode("now")} /> Send now</Label>
                  <Label className="font-normal"><input type="radio" checked={mode === "schedule"} onChange={() => setMode("schedule")} /> Schedule</Label>
                </div>
                {mode === "schedule" && (
                  <Field hint={`Time zone: ${timezone}`}>
                    <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
                  </Field>
                )}
              </div>
              <div className="grid gap-2">
                <p className="text-sm font-medium">Message preview</p>
                {preview?.channel === "whatsapp" && <WhatsAppBubble text={preview.text} header={preview.templateName ?? undefined} imageUrl={preview.headerImageUrl} />}
                {preview?.channel === "email" && (
                  <div className="overflow-hidden rounded-lg border">
                    <div className="border-b bg-muted/50 px-3 py-2 text-sm font-medium">{preview.subject}</div>
                    <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="h-64 w-full bg-white" />
                  </div>
                )}
              </div>
              <Label className="items-start font-normal leading-snug">
                <Checkbox className="mt-0.5" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} />
                I confirm this campaign should be sent to {aud.eligible.toLocaleString()} customer(s) who gave {channel === "whatsapp" ? "WhatsApp" : "email"} marketing consent.
              </Label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={launching}>Cancel</Button>
            <Button onClick={launch} loading={launching} disabled={!confirm || (mode === "schedule" && !when)}>
              <Rocket /> {mode === "now" ? "Send now" : "Schedule campaign"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
