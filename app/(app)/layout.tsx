import { requireUser } from "@/lib/auth/session";
import { can, ROLE_LABELS } from "@/lib/auth/rbac";
import { getSettings } from "@/lib/settings";
import { integrationStatus } from "@/lib/env";
import { AppShell } from "@/components/app/shell";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const settings = await getSettings();
  const status = integrationStatus();
  return (
    <AppShell
      user={{ name: user.name, email: user.email, roleLabel: ROLE_LABELS[user.role] }}
      workspace={settings.workspace_name}
      canSettings={can(user.role, "settings:view")}
      canAudit={can(user.role, "audit:view")}
      simulation={{ whatsapp: status.whatsapp.mock, email: status.email.mock }}
    >
      {children}
    </AppShell>
  );
}
