/** Dependency-free stacked bar chart of daily message volume by channel. */
export function VolumeChart({ data, days, from }: { data: { day: string; channel: string; count: number }[]; days: number; from: string }) {
  const start = new Date(`${from}T00:00:00Z`);
  const list = Array.from({ length: days }, (_, i) => new Date(start.getTime() + i * 86400_000).toISOString().slice(0, 10));
  const by = (day: string, ch: string) => data.find((d) => d.day === day && d.channel === ch)?.count ?? 0;
  const max = Math.max(1, ...list.map((d) => by(d, "whatsapp") + by(d, "email")));
  const total = data.reduce((s, d) => s + d.count, 0);
  if (!total) return <p className="py-10 text-center text-sm text-muted-foreground">No messages in this period.</p>;
  return (
    <div>
      <div className="flex h-48 items-end gap-1.5">
        {list.map((d) => {
          const wa = by(d, "whatsapp");
          const em = by(d, "email");
          return (
            <div key={d} className="group relative flex h-full flex-1 flex-col justify-end" title={`${d}: ${wa} WhatsApp, ${em} email`}>
              <div className="rounded-t-sm bg-primary/80" style={{ height: `${(em / max) * 100}%` }} />
              <div className="bg-success/80" style={{ height: `${(wa / max) * 100}%` }} />
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
        <span>{list[0]}</span>
        <span>{list[list.length - 1]}</span>
      </div>
      <div className="mt-3 flex gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-success/80" /> WhatsApp</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-primary/80" /> Email</span>
      </div>
    </div>
  );
}
