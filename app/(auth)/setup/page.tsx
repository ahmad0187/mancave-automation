import { redirect } from "next/navigation";
import { queryOne } from "@/lib/db";
import { env } from "@/lib/env";
import { Alert } from "@/components/ui/misc";
import { SetupForm } from "./setup-form";

export const metadata = { title: "First-time setup" };
export const dynamic = "force-dynamic";

export default async function SetupPage() {
  let hasUsers = false;
  try {
    const row = await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM users");
    hasUsers = Number(row?.n ?? 0) > 0;
  } catch {
    /* tables may not exist yet — setup will run migrations */
  }
  if (hasUsers) redirect("/login");
  const tokenSet = !!env().SETUP_TOKEN;
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Create the administrator</h1>
        <p className="text-sm text-muted-foreground">This page works once. It prepares the database and creates the owner account for the Man Cave workspace.</p>
      </div>
      {!tokenSet ? (
        <Alert tone="warning" title="Setup is locked">
          Add a <code>SETUP_TOKEN</code> environment variable (any long random value) in Hostinger, restart the app, then reload this page.
        </Alert>
      ) : (
        <SetupForm />
      )}
    </div>
  );
}
