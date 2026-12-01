"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/client/api";

export function SyncMetaButton({ disabled }: { disabled?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      disabled={disabled}
      loading={busy}
      title={disabled ? "Configure WhatsApp credentials first" : "Fetch templates and approval statuses from Meta"}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await api<{ updated: number; created: number; total: number }>("/api/templates/sync", { method: "POST" });
          toast.success(`Synced ${r.total} template(s) from Meta: ${r.updated} updated, ${r.created} added`);
          router.refresh();
        } catch (e) {
          toast.error((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <RefreshCw /> Sync from Meta
    </Button>
  );
}
