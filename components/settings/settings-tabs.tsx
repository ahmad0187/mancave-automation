"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, XCircle, PlugZap, Mail, MessageCircle, Sparkles, Clock, Copy, UserPlus } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, NativeSelect } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Alert } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { api, ClientApiError } from "@/lib/client/api";

type Settings = { workspace_name: string; timezone: string; ai_enabled: boolean; default_sender_name: string; default_reply_to: string; test_whatsapp_number: string; test_email: string };
type Integrations = {
  appUrl: string;
  whatsapp: { configured: boolean; missing: string[]; wabaId: boolean; phoneNumberId: boolean; token: boolean; appSecret: boolean; verifyToken: boolean; mock: boolean; wabaIdMasked: string; phoneNumberIdMasked: string; graphVersion: string; webhookUrl: string; lastWebhook: string | null };
  email: { configured: boolean; missing: string[]; webhookSecret: boolean; postalAddress: boolean; mock: boolean; from: string | null; fromName: string | null; replyTo: string | null; webhookUrl: string; lastWebhook: string | null };
  ai: { configured: boolean; model: string };
  cron: { configured: boolean; url: string; lastRun: string | null; lastError: string | null; pending: number };
  session: { configured: boolean; weak: boolean };
};

function Status({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <span>{label}</span>
      {ok ? <span className="flex items-center gap-1 text-success"><CheckCircle2 className="size-4" /> Configured</span> : <span className="flex items-center gap-1 text-muted-foreground"><XCircle className="size-4" /> Not configured</span>}
    </div>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex gap-2">
        <Input readOnly value={value} className="font-mono text-xs" />
        <Button variant="outline" size="icon" type="button" onClick={() => { navigator.clipboard?.writeText(value); toast.success("Copied"); }} aria-label={`Copy ${label}`}><Copy /></Button>
      </div>
    </div>
  );
}

const TIMEZONES = ["Asia/Karachi", "Asia/Dubai", "Asia/Riyadh", "Asia/Kolkata", "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "Australia/Sydney", "UTC"];

export function SettingsTabs(p: { tab: string; canSettings: boolean; canEditSettings: boolean; canManageUsers: boolean; currentUserId: number; settings: Settings; profile: { name: string; email: string; phone: string; role: string }; users: { id: number; name: string; email: string; role: string; status: string; last_login_at: string | null }[]; integrations: Integrations }) {
  const router = useRouter();
  const [s, setS] = useState(p.settings);
  const [busy, setBusy] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [testResult, setTestResult] = useState<Record<string, { ok: boolean; simulated: boolean; message: string }>>({});
  const [testEmailTo, setTestEmailTo] = useState(p.settings.test_email || p.profile.email);
  const [profile, setProfile] = useState({ name: p.profile.name, phone: p.profile.phone });
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [newUser, setNewUser] = useState({ name: "", email: "", role: "manager", password: "" });
  const i = p.integrations;

  async function run(key: string, fn: () => Promise<void>) {
    setBusy(key);
    setFields({});
    try {
      await fn();
    } catch (e) {
      toast.error((e as Error).message);
      if (e instanceof ClientApiError) setFields(e.fields ?? {});
    } finally {
      setBusy(null);
    }
  }
  const test = (integration: string, to?: string) =>
    run(integration, async () => {
      const r = await api<{ ok: boolean; simulated: boolean; message: string }>("/api/settings/test", { body: { integration, to } });
      setTestResult((t) => ({ ...t, [integration]: r }));
    });

  return (
    <Tabs defaultValue={p.tab} onValueChange={(t) => router.replace(`/settings?tab=${t}`, { scroll: false })}>
      <TabsList className="flex-wrap">
        {p.canSettings && <TabsTrigger value="general">General</TabsTrigger>}
        {p.canSettings && <TabsTrigger value="integrations">Integrations</TabsTrigger>}
        <TabsTrigger value="profile">Profile</TabsTrigger>
        <TabsTrigger value="security">Security</TabsTrigger>
        {p.canManageUsers && <TabsTrigger value="users">Users</TabsTrigger>}
      </TabsList>

      {p.canSettings && (
        <TabsContent value="general">
          <Card className="max-w-2xl">
            <CardHeader><CardTitle>Workspace</CardTitle><CardDescription>Shown across the app and in email footers.</CardDescription></CardHeader>
            <CardContent className="grid gap-4">
              <Field label="Workspace name" error={fields.workspace_name}><Input value={s.workspace_name} disabled={!p.canEditSettings} onChange={(e) => setS({ ...s, workspace_name: e.target.value })} /></Field>
              <Field label="Time zone" hint="Dates are stored in UTC and shown in this time zone. Schedule times use it too." error={fields.timezone}>
                <NativeSelect value={s.timezone} disabled={!p.canEditSettings} onChange={(e) => setS({ ...s, timezone: e.target.value })}>
                  {[...new Set([s.timezone, ...TIMEZONES])].map((tz) => <option key={tz} value={tz}>{tz}</option>)}
                </NativeSelect>
              </Field>
              <Field label="Default email sender name" hint="Shown as the From name. The sender address comes from EMAIL_FROM."><Input value={s.default_sender_name} disabled={!p.canEditSettings} onChange={(e) => setS({ ...s, default_sender_name: e.target.value })} /></Field>
              <Field label="Default reply-to address" error={fields.default_reply_to}><Input type="email" value={s.default_reply_to} disabled={!p.canEditSettings} onChange={(e) => setS({ ...s, default_reply_to: e.target.value })} /></Field>
              <Field label="Test WhatsApp number" hint="Pre-filled for campaign test sends. International format." error={fields.test_whatsapp_number}><Input value={s.test_whatsapp_number} disabled={!p.canEditSettings} onChange={(e) => setS({ ...s, test_whatsapp_number: e.target.value })} placeholder="+923001234567" /></Field>
              <Field label="Test email address" error={fields.test_email}><Input type="email" value={s.test_email} disabled={!p.canEditSettings} onChange={(e) => setS({ ...s, test_email: e.target.value })} /></Field>
              <div className="flex items-center justify-between rounded-lg border p-3">
                <div><p className="text-sm font-medium">AI writing assistance</p><p className="text-xs text-muted-foreground">{i.ai.configured ? `Uses OpenAI (${i.ai.model}). Drafts only — never sends.` : "OPENAI_API_KEY is not set."}</p></div>
                <Switch checked={s.ai_enabled} disabled={!p.canEditSettings} onCheckedChange={(v) => setS({ ...s, ai_enabled: v })} />
              </div>
              {p.canEditSettings && <div><Button loading={busy === "general"} onClick={() => run("general", async () => { await api("/api/settings", { method: "PUT", body: s }); toast.success("Settings saved"); router.refresh(); })}>Save settings</Button></div>}
            </CardContent>
          </Card>
        </TabsContent>
      )}

      {p.canSettings && (
        <TabsContent value="integrations" className="grid gap-6 lg:grid-cols-2">
          <Alert tone="info" className="lg:col-span-2" title="Credentials live in environment variables">Secrets are never shown here. Set them in Hostinger hPanel → your Node.js app → Environment variables, then restart the app. See the README for where to obtain each value.</Alert>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><MessageCircle className="size-4" /> WhatsApp Cloud API {i.whatsapp.mock ? <Badge variant="warning">Simulation</Badge> : <Badge variant="success">Live</Badge>}</CardTitle>
              <CardDescription>Official Meta WhatsApp Business Platform · Graph {i.whatsapp.graphVersion}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <div className="divide-y">
                <Status ok={i.whatsapp.wabaId} label={`WhatsApp Business Account ID ${i.whatsapp.wabaId ? `(${i.whatsapp.wabaIdMasked})` : ""}`} />
                <Status ok={i.whatsapp.phoneNumberId} label={`Phone Number ID ${i.whatsapp.phoneNumberId ? `(${i.whatsapp.phoneNumberIdMasked})` : ""}`} />
                <Status ok={i.whatsapp.token} label="Access token" />
                <Status ok={i.whatsapp.appSecret} label="Meta App Secret (webhook signatures)" />
                <Status ok={i.whatsapp.verifyToken} label="Webhook verify token" />
              </div>
              <CopyRow label="Webhook callback URL (paste into Meta)" value={i.whatsapp.webhookUrl} />
              <p className="text-xs text-muted-foreground">Last webhook received: {i.whatsapp.lastWebhook ? new Date(i.whatsapp.lastWebhook).toLocaleString() : "never"}</p>
              <div><Button variant="outline" loading={busy === "whatsapp"} onClick={() => test("whatsapp")}><PlugZap /> Test connection</Button></div>
              {testResult.whatsapp && <Alert tone={testResult.whatsapp.ok ? "success" : testResult.whatsapp.simulated ? "warning" : "error"}>{testResult.whatsapp.message}</Alert>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Mail className="size-4" /> Resend email {i.email.mock ? <Badge variant="warning">Simulation</Badge> : <Badge variant="success">Live</Badge>}</CardTitle>
              <CardDescription>Sender: {i.email.from ? `${i.email.fromName ?? ""} <${i.email.from}>` : "not set"}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              <div className="divide-y">
                <Status ok={!i.email.missing.includes("RESEND_API_KEY")} label="Resend API key" />
                <Status ok={!i.email.missing.includes("EMAIL_FROM")} label="Verified sender address (EMAIL_FROM)" />
                <Status ok={i.email.webhookSecret} label="Webhook signing secret" />
                <Status ok={i.email.postalAddress} label="Postal address for email footer" />
              </div>
              <CopyRow label="Webhook endpoint URL (paste into Resend)" value={i.email.webhookUrl} />
              <p className="text-xs text-muted-foreground">Last webhook received: {i.email.lastWebhook ? new Date(i.email.lastWebhook).toLocaleString() : "never"}</p>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" loading={busy === "email"} onClick={() => test("email")}><PlugZap /> Check sender domain</Button>
              </div>
              {testResult.email && <Alert tone={testResult.email.ok ? "success" : testResult.email.simulated ? "warning" : "error"}>{testResult.email.message}</Alert>}
              <div className="flex gap-2">
                <Input type="email" value={testEmailTo} onChange={(e) => setTestEmailTo(e.target.value)} />
                <Button variant="outline" loading={busy === "email_send"} onClick={() => test("email_send", testEmailTo)}>Send test email</Button>
              </div>
              {testResult.email_send && <Alert tone={testResult.email_send.ok && !testResult.email_send.simulated ? "success" : testResult.email_send.simulated ? "warning" : "error"}>{testResult.email_send.message}</Alert>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Clock className="size-4" /> Queue processor (cron)</CardTitle><CardDescription>Hostinger Cron Jobs call this endpoint every minute.</CardDescription></CardHeader>
            <CardContent className="grid gap-3">
              <Status ok={i.cron.configured} label="CRON_SECRET" />
              <CopyRow label="Cron endpoint" value={i.cron.url} />
              <p className="text-sm">Last run: {i.cron.lastRun ? new Date(i.cron.lastRun).toLocaleString() : "never"} · {i.cron.pending} message(s) waiting</p>
              {i.cron.lastError && <Alert tone="error">Last run failed: {i.cron.lastError}</Alert>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Sparkles className="size-4" /> AI &amp; security</CardTitle></CardHeader>
            <CardContent className="grid gap-1">
              <Status ok={i.ai.configured} label={`OpenAI API key (${i.ai.model})`} />
              <Status ok={i.session.configured && !i.session.weak} label="SESSION_SECRET (32+ characters)" />
              {i.session.weak && <Alert tone="warning">SESSION_SECRET is shorter than 32 characters. Use a long random value.</Alert>}
            </CardContent>
          </Card>
        </TabsContent>
      )}

      <TabsContent value="profile">
        <Card className="max-w-xl">
          <CardHeader><CardTitle>Your profile</CardTitle><CardDescription>{p.profile.email} · {p.profile.role}</CardDescription></CardHeader>
          <CardContent className="grid gap-4">
            <Field label="Name" error={fields.name}><Input value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></Field>
            <Field label="Mobile number" hint="Used as the default for WhatsApp test messages." error={fields.phone}><Input value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} placeholder="+923001234567" /></Field>
            <div><Button loading={busy === "profile"} onClick={() => run("profile", async () => { await api("/api/auth/profile", { method: "PUT", body: profile }); toast.success("Profile saved"); router.refresh(); })}>Save profile</Button></div>
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="security">
        <Card className="max-w-xl">
          <CardHeader><CardTitle>Change password</CardTitle><CardDescription>Other devices are signed out after a change.</CardDescription></CardHeader>
          <CardContent className="grid gap-4">
            <Field label="Current password" error={fields.current}><Input type="password" autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} /></Field>
            <Field label="New password" hint="At least 12 characters, mixing letters with numbers or symbols." error={fields.next}><Input type="password" autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} /></Field>
            <Field label="Confirm new password" error={fields.confirm}><Input type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field>
            <div><Button loading={busy === "pw"} onClick={() => run("pw", async () => { await api("/api/auth/password", { body: pw }); setPw({ current: "", next: "", confirm: "" }); toast.success("Password changed"); })}>Change password</Button></div>
          </CardContent>
        </Card>
      </TabsContent>

      {p.canManageUsers && (
        <TabsContent value="users" className="grid gap-6">
          <Card>
            <CardHeader><CardTitle>Users</CardTitle><CardDescription>Owner: full access. Administrator: launch campaigns and edit settings. Campaign manager: customers, imports, templates and drafts. Viewer: read-only.</CardDescription></CardHeader>
            <Table>
              <THead><TR><TH>Name</TH><TH>Email</TH><TH>Role</TH><TH>Status</TH><TH>Last sign-in</TH></TR></THead>
              <TBody>
                {p.users.map((u) => (
                  <TR key={u.id}>
                    <TD>{u.name}</TD>
                    <TD className="text-sm">{u.email}</TD>
                    <TD>
                      {u.role === "owner" || u.id === p.currentUserId ? <Badge variant="secondary">{u.role}</Badge> : (
                        <NativeSelect className="h-8 w-auto" value={u.role} onChange={(e) => run(`u${u.id}`, async () => { await api(`/api/users/${u.id}`, { method: "PUT", body: { role: e.target.value } }); toast.success("Role updated"); router.refresh(); })}>
                          <option value="admin">Administrator</option>
                          <option value="manager">Campaign manager</option>
                          <option value="viewer">Viewer</option>
                        </NativeSelect>
                      )}
                    </TD>
                    <TD>
                      {u.role === "owner" || u.id === p.currentUserId ? <Badge variant="success">{u.status}</Badge> : (
                        <Button size="sm" variant="outline" onClick={() => run(`s${u.id}`, async () => { await api(`/api/users/${u.id}`, { method: "PUT", body: { status: u.status === "active" ? "disabled" : "active" } }); toast.success("Updated"); router.refresh(); })}>{u.status === "active" ? "Disable" : "Enable"}</Button>
                      )}
                    </TD>
                    <TD className="text-xs text-muted-foreground">{u.last_login_at ? new Date(u.last_login_at).toLocaleString() : "never"}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </Card>
          <Card className="max-w-xl">
            <CardHeader><CardTitle className="flex items-center gap-2"><UserPlus className="size-4" /> Add user</CardTitle><CardDescription>Share the initial password securely; they can change it under Security.</CardDescription></CardHeader>
            <CardContent className="grid gap-3">
              <Field label="Name" error={fields.name}><Input value={newUser.name} onChange={(e) => setNewUser({ ...newUser, name: e.target.value })} /></Field>
              <Field label="Email" error={fields.email}><Input type="email" value={newUser.email} onChange={(e) => setNewUser({ ...newUser, email: e.target.value })} /></Field>
              <Field label="Role">
                <NativeSelect value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}>
                  <option value="admin">Administrator</option>
                  <option value="manager">Campaign manager</option>
                  <option value="viewer">Viewer</option>
                </NativeSelect>
              </Field>
              <Field label="Initial password" error={fields.password}><Input type="password" autoComplete="new-password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} /></Field>
              <div><Button loading={busy === "newuser"} onClick={() => run("newuser", async () => { await api("/api/users", { body: newUser }); setNewUser({ name: "", email: "", role: "manager", password: "" }); toast.success("User added"); router.refresh(); })}>Add user</Button></div>
            </CardContent>
          </Card>
        </TabsContent>
      )}
    </Tabs>
  );
}
