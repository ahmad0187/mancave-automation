"use client";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Copy, Pause, Play, XCircle, Download, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/app/confirm";
import { api } from "@/lib/client/api";

export function CampaignControls({ id, status, canEdit, canLaunch }: { id: number; status: string; canEdit: boolean; canLaunch: boolean }) {
  const router = useRouter();
  async function act(action: string) {
    try {
      const r = await api<{ id?: number }>(`/api/campaigns/${id}/action`, { body: { action } });
      toast.success({ pause: "Campaign paused", resume: "Campaign resumed", cancel: "Campaign cancelled", duplicate: "Copy created" }[action] ?? "Done");
      if (action === "duplicate" && r.id) router.push(`/campaigns/${r.id}`);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  const active = ["scheduled", "queued", "running"].includes(status);
  return (
    <div className="flex flex-wrap gap-2">
      {status !== "draft" && <Button variant="outline" asChild><a href={`/api/campaigns/${id}/export`}><Download /> Export CSV</a></Button>}
      {canEdit && <Button variant="outline" onClick={() => act("duplicate")}><Copy /> Duplicate</Button>}
      {canEdit && active && <Button variant="outline" onClick={() => act("pause")}><Pause /> Pause</Button>}
      {canLaunch && status === "paused" && <Button onClick={() => act("resume")}><Play /> Resume</Button>}
      {canEdit && (active || status === "paused") && (
        <ConfirmButton title="Cancel this campaign?" description="Messages not yet sent will be cancelled. Messages already sent cannot be recalled." confirmLabel="Cancel campaign" destructive onConfirm={() => act("cancel")} trigger={(open) => <Button variant="outline" onClick={open}><XCircle /> Cancel</Button>} />
      )}
      {canEdit && (status === "draft" || status === "cancelled") && (
        <ConfirmButton
          title="Delete this campaign?"
          description="This permanently removes the campaign."
          confirmLabel="Delete"
          destructive
          onConfirm={async () => {
            try {
              await api(`/api/campaigns/${id}`, { method: "DELETE" });
              toast.success("Campaign deleted");
              router.push("/campaigns");
              router.refresh();
            } catch (e) {
              toast.error((e as Error).message);
            }
          }}
          trigger={(open) => <Button variant="ghost" onClick={open}><Trash2 /> Delete</Button>}
        />
      )}
    </div>
  );
}
