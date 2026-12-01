import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getSegment } from "@/lib/segments";
import { segmentEditorData } from "@/lib/segment-page-data";
import { PageHeader } from "@/components/ui/misc";
import { SegmentEditor, type Filters } from "@/components/segments/segment-editor";

export const metadata = { title: "Edit segment" };

export default async function EditSegmentPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser("segments:edit");
  const id = Number((await params).id);
  const seg = Number.isInteger(id) && id > 0 ? await getSegment(id) : null;
  if (!seg) notFound();
  const data = await segmentEditorData();
  return (
    <>
      <PageHeader title={seg.name} description="Edit segment filters." />
      <SegmentEditor id={id} initial={{ name: seg.name, description: seg.description ?? "", filters: { ...seg.filters, createdFrom: seg.filters.createdFrom || "", createdTo: seg.filters.createdTo || "" } as Filters }} {...data} />
    </>
  );
}
