import { AcceltorMark } from "@/components/brand";
import { verifyUnsubscribeToken } from "@/lib/unsubscribe";
import { getSettings } from "@/lib/settings";

export const metadata = { title: "Unsubscribe" };
export const dynamic = "force-dynamic";

export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ t?: string; done?: string; test?: string }> }) {
  const sp = await searchParams;
  const s = await getSettings().catch(() => ({ workspace_name: "Man Cave" }));
  const valid = sp.t ? verifyUnsubscribeToken(sp.t) : null;
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 p-6">
      <div className="w-full max-w-md rounded-xl border bg-card p-8 text-center shadow-sm">
        <AcceltorMark className="mx-auto mb-4 size-10" />
        {sp.done ? (
          <>
            <h1 className="text-xl font-semibold">You’re unsubscribed</h1>
            <p className="mt-2 text-sm text-muted-foreground">You will no longer receive marketing emails from {s.workspace_name}. It can take effect immediately; no further action is needed.</p>
          </>
        ) : sp.test ? (
          <>
            <h1 className="text-xl font-semibold">Test unsubscribe link</h1>
            <p className="mt-2 text-sm text-muted-foreground">This link came from a test email, so nothing was changed. Real campaign emails contain a personal link.</p>
          </>
        ) : valid ? (
          <>
            <h1 className="text-xl font-semibold">Unsubscribe from {s.workspace_name} emails?</h1>
            <p className="mt-2 text-sm text-muted-foreground">Confirm below and we’ll stop sending you marketing emails.</p>
            <form method="post" action="/api/unsubscribe" className="mt-6">
              <input type="hidden" name="t" value={sp.t} />
              <button type="submit" className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90">Unsubscribe</button>
            </form>
          </>
        ) : (
          <>
            <h1 className="text-xl font-semibold">Link not valid</h1>
            <p className="mt-2 text-sm text-muted-foreground">This unsubscribe link is incomplete or invalid. Please use the link from the most recent email, or reply to that email asking to be removed.</p>
          </>
        )}
      </div>
    </div>
  );
}
