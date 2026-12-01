import Link from "next/link";
import { Filter, Plus } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/rbac";
import { countSegment, describeFilters, listSegments } from "@/lib/segments";
import { query } from "@/lib/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/ui/misc";

export const metadata = { title: "Segments" };

export default async function SegmentsPage() {
  const user = await requireUser("customers:view");
  const [segments, tags] = await Promise.all([listSegments(), query<{ id: number; name: string }>("SELECT id, name FROM tags")]);
  const tagNames = new Map(tags.map((t) => [Number(t.id), t.name]));
  const counts = await Promise.all(segments.map((s) => countSegment(s.filters)));
  const editable = can(user.role, "segments:edit");
  return (
    <>
      <PageHeader title="Segments" description="Saved customer groups you can target in campaigns." actions={editable && <Button asChild><Link href="/segments/new"><Plus /> New segment</Link></Button>} />
      {segments.length === 0 ? (
        <EmptyState icon={Filter} title="No segments yet" description="Group customers by tags, location, status, consent or import source." action={editable && <Button asChild><Link href="/segments/new">Create segment</Link></Button>} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {segments.map((s, i) => (
            <Card key={s.id} className="flex flex-col">
              <CardHeader>
                <CardTitle>{editable ? <Link href={`/segments/${s.id}`} className="hover:underline">{s.name}</Link> : s.name}</CardTitle>
                {s.description && <CardDescription>{s.description}</CardDescription>}
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-3">
                <div className="flex flex-wrap gap-1">{describeFilters(s.filters, tagNames).map((d) => <Badge key={d} variant="secondary">{d}</Badge>)}</div>
                <div className="mt-auto grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-md bg-muted p-2"><div className="text-base font-semibold tabular-nums">{counts[i].total.toLocaleString()}</div>customers</div>
                  <div className="rounded-md bg-muted p-2"><div className="text-base font-semibold tabular-nums">{counts[i].whatsappEligible.toLocaleString()}</div>WhatsApp ok</div>
                  <div className="rounded-md bg-muted p-2"><div className="text-base font-semibold tabular-nums">{counts[i].emailEligible.toLocaleString()}</div>email ok</div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
