import { redirect } from "next/navigation";
import Link from "next/link";
import { getSession } from "@/lib/auth/session";
import { queryOne } from "@/lib/db";
import { ConfigError } from "@/lib/env";
import { Alert } from "@/components/ui/misc";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage() {
  let needsSetup = false;
  let configProblem: string | null = null;
  let signedIn = false;
  try {
    signedIn = !!(await getSession());
    const row = await queryOne<{ n: number }>("SELECT COUNT(*) AS n FROM users");
    needsSetup = Number(row?.n ?? 0) === 0;
  } catch (err) {
    if (err instanceof ConfigError) configProblem = err.message;
    else if ((err as { code?: string }).code === "ER_NO_SUCH_TABLE") needsSetup = true;
    else configProblem = "The database could not be reached. Check DATABASE_HOST, DATABASE_NAME, DATABASE_USER and DATABASE_PASSWORD.";
  }
  if (signedIn) redirect("/dashboard");
  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold">Sign in</h1>
        <p className="text-sm text-muted-foreground">Acceltor Outreach · Man Cave workspace</p>
      </div>
      {configProblem && <Alert tone="error" title="Setup required">{configProblem}</Alert>}
      {needsSetup && !configProblem && (
        <Alert tone="info" title="No administrator yet">
          Create the first administrator on the <Link href="/setup">setup page</Link>.
        </Alert>
      )}
      <LoginForm />
    </div>
  );
}
