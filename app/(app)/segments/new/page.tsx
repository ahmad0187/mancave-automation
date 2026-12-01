import { requireUser } from "@/lib/auth/session";
import { segmentFiltersSchema } from "@/lib/segments";
import { segmentEditorData } from "@/lib/segment-page-data";
import { PageHeader } from "@/components/ui/misc";
import { SegmentEditor, type Filters } from "@/components/segments/segment-editor";

export const metadata = { title: "New segment" };

export default async function NewSegmentPage({ searchParams }: { searchParams: Promise<{ filters?: string }> }) {
  await requireUser("segments:edit");
  const sp = await searchParams;
  let filters = segmentFiltersSchema.parse({});
  try {
    if (sp.filters) filters = segmentFiltersSchema.parse(JSON.parse(sp.filters));
  } catch {
    /* ignore malformed */
  }
  const data = await segmentEditorData();
  return (
    <>
      <PageHeader title="New segment" description="Save a reusable group of customers for campaigns." />
      <SegmentEditor initial={{ name: "", description: "", filters: { ...filters, createdFrom: filters.createdFrom || "", createdTo: filters.createdTo || "" } as Filters }} {...data} />
    </>
  );
}
