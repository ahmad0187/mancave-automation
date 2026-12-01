"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { api, ClientApiError } from "@/lib/client/api";

export function SetupForm() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError(null);
    setFields({});
    try {
      await api("/api/setup", { body: f });
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      if (err instanceof ClientApiError) {
        setError(err.message);
        setFields(err.fields ?? {});
      } else setError("Setup failed. Check the server logs.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {error && <Alert tone="error">{error}</Alert>}
      <Field label="Setup token" hint="The SETUP_TOKEN value from your environment variables." error={fields.token}>
        <Input name="token" type="password" required autoComplete="off" />
      </Field>
      <Field label="Your name" error={fields.name}>
        <Input name="name" required autoComplete="name" />
      </Field>
      <Field label="Email" error={fields.email}>
        <Input name="email" type="email" required autoComplete="username" />
      </Field>
      <Field label="Password" hint="At least 12 characters, mixing letters with numbers or symbols." error={fields.password}>
        <Input name="password" type="password" required autoComplete="new-password" minLength={12} />
      </Field>
      <Field label="Confirm password" error={fields.confirm}>
        <Input name="confirm" type="password" required autoComplete="new-password" />
      </Field>
      <Button type="submit" className="w-full" loading={busy}>
        Create administrator
      </Button>
    </form>
  );
}
