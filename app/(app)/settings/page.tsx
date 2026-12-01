import { requireUser } from "@/lib/auth/session";
import { can, ROLE_LABELS } from "@/lib/auth/rbac";
import { getSettings } from "@/lib/settings";
import { config, env, integrationStatus, mask } from "@/lib/env";
import { query, queryOne } from "@/lib/db";
import { queueHealth } from "@/lib/queue";
import { PageHeader } from "@/components/ui/misc";
import { SettingsTabs } from "@/components/settings/settings-tabs";

export const metadata = { title: "Settings" };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const canSettings = can(user.role, "settings:view");
  const settings = await getSettings();
  const status = integrationStatus();
  const e = env();
  const appUrl = config.appUrl();
  const [users, health, lastWebhook] = await Promise.all([
    can(user.role, "users:manage") ? query<{ id: number; name: string; email: string; role: string; status: string; last_login_at: Date | null }>("SELECT id, name, email, role, status, last_login_at FROM users ORDER BY id") : Promise.resolve([]),
    queueHealth(),
    query<{ provider: string; received_at: Date }>("SELECT provider, MAX(received_at) AS received_at FROM webhook_events GROUP BY provider"),
  ]);
  const me = await queryOne<{ phone: string | null }>("SELECT phone FROM users WHERE id = ?", [user.id]);
  const lastWa = lastWebhook.find((w) => w.provider === "whatsapp")?.received_at ?? null;
  const lastResend = lastWebhook.find((w) => w.provider === "resend")?.received_at ?? null;
  const tab = sp.tab ?? (canSettings ? "general" : "profile");

  return (
    <>
      <PageHeader title="Settings" description="Workspace, integrations and your account." />
      <SettingsTabs
        tab={tab}
        canSettings={canSettings}
        canEditSettings={can(user.role, "settings:edit")}
        canManageUsers={can(user.role, "users:manage")}
        currentUserId={user.id}
        settings={settings}
        profile={{ name: user.name, email: user.email, phone: me?.phone ?? "", role: ROLE_LABELS[user.role] }}
        users={users.map((u) => ({ ...u, id: Number(u.id), last_login_at: u.last_login_at ? new Date(u.last_login_at).toISOString() : null }))}
        integrations={{
          appUrl,
          whatsapp: {
            ...status.whatsapp,
            wabaIdMasked: mask(e.WHATSAPP_BUSINESS_ACCOUNT_ID),
            phoneNumberIdMasked: mask(e.WHATSAPP_PHONE_NUMBER_ID),
            graphVersion: config.graphVersion(),
            webhookUrl: `${appUrl}/api/webhooks/whatsapp`,
            lastWebhook: lastWa ? new Date(lastWa).toISOString() : null,
          },
          email: {
            ...status.email,
            from: e.EMAIL_FROM ?? null,
            fromName: e.EMAIL_FROM_NAME ?? null,
            replyTo: e.EMAIL_REPLY_TO ?? null,
            webhookUrl: `${appUrl}/api/webhooks/resend`,
            lastWebhook: lastResend ? new Date(lastResend).toISOString() : null,
          },
          ai: { ...status.ai, model: config.openAiModel() },
          cron: {
            ...status.cron,
            url: `${appUrl}/api/cron/process`,
            lastRun: health.lastRun ? new Date(health.lastRun.started_at).toISOString() : null,
            lastError: health.lastRun?.error ?? null,
            pending: health.pending,
          },
          session: status.session,
        }}
      />
    </>
  );
}
