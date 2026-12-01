"use client";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const config = /not configured|DATABASE_|ECONNREFUSED|ER_ACCESS_DENIED|ER_NO_SUCH_TABLE/i.test(error.message);
  return (
    <div className="mx-auto max-w-xl space-y-4 py-16">
      <Alert tone="error" title="Something went wrong">
        {config
          ? "The application could not reach a correctly configured database. Check the DATABASE_* environment variables and run the database migrations (see README)."
          : "An unexpected error occurred. Try again; if it keeps happening, check the server logs."}
        {error.digest && <div className="mt-1 text-xs">Reference: {error.digest}</div>}
      </Alert>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
