"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { NativeSelect } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { RecipientStatus } from "@/components/status";
import { api } from "@/lib/client/api";
import { formatDateTime } from "@/lib/utils";

type Row = { id: number; customer_id: number | null; full_name: string | null; destination: string | null; status: string; skip_reason: string | null; attempts: number; last_error: string | null; next_attempt_at: string | null; sent_at: string | null; delivered_at: string | null; read_at: string | null; failed_at: string | null };

export function RecipientsTable({ id, timezone, live }: { id: number; timezone: string; live: boolean }) {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: Row[]; total: number; pages: number } | null>(null);
  useEffect(() => {
    let stop = false;
    const load = () => api<{ rows: Row[]; total: number; pages: number }>(`/api/campaigns/${id}/recipients?status=${status}&page=${page}`).then((d) => !stop && setData(d)).catch(() => {});
    load();
    const t = live ? setInterval(load, 15000) : undefined;
    return () => { stop = true; if (t) clearInterval(t); };
  }, [id, status, page, live]);
  return (
    <div>
      <div className="flex items-center justify-between gap-2 p-4">
        <NativeSelect className="w-auto" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {["pending", "processing", "retry", "sent", "delivered", "read", "failed", "bounced", "complained", "skipped", "cancelled", "simulated"].map((s) => <option key={s} value={s}>{s}</option>)}
        </NativeSelect>
        {data && <span className="text-sm text-muted-foreground">{data.total.toLocaleString()} recipient(s)</span>}
      </div>
      {!data ? <Skeleton className="m-4 h-40" /> : (
        <>
          <Table>
            <THead><TR><TH>Customer</TH><TH>To</TH><TH>Status</TH><TH>Details</TH><TH>Updated</TH></TR></THead>
            <TBody>
              {data.rows.map((r) => (
                <TR key={r.id}>
                  <TD>{r.customer_id ? <Link href={`/customers/${r.customer_id}`} className="hover:underline">{r.full_name || `#${r.customer_id}`}</Link> : <span className="text-muted-foreground">Deleted</span>}</TD>
                  <TD className="text-xs">{r.destination}</TD>
                  <TD><RecipientStatus status={r.status} /></TD>
                  <TD className="max-w-sm text-xs text-muted-foreground">
                    {r.skip_reason || r.last_error || (r.attempts > 1 ? `${r.attempts} attempts` : "")}
                    {r.status === "retry" && r.next_attempt_at && ` · next try ${formatDateTime(r.next_attempt_at, timezone)}`}
                  </TD>
                  <TD className="text-xs whitespace-nowrap text-muted-foreground">{formatDateTime(r.read_at || r.delivered_at || r.failed_at || r.sent_at, timezone)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          {data.pages > 1 && (
            <div className="flex items-center justify-end gap-2 border-t p-3 text-sm">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <span>{page} / {data.pages}</span>
              <Button size="sm" variant="outline" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
