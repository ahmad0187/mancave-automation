"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Search, X, Save } from "lucide-react";
import { Input, NativeSelect } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

export function CustomerFilterBar({ tags, countries, canSaveSegment, filtersJson }: { tags: { id: number; name: string }[]; countries: { code: string; name: string }[]; canSaveSegment: boolean; filtersJson: string }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [q, setQ] = useState(sp.get("q") ?? "");

  function set(key: string, value: string) {
    const u = new URLSearchParams(sp.toString());
    if (value) u.set(key, value);
    else u.delete(key);
    u.delete("page");
    router.push(`/customers?${u}`);
  }
  useEffect(() => {
    const t = setTimeout(() => {
      if ((sp.get("q") ?? "") !== q) set("q", q.trim());
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const active = ["q", "status", "wa", "em", "tag", "country", "city", "import"].some((k) => sp.get(k));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-56 flex-1">
        <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, phone, city…" className="pl-9" aria-label="Search customers" />
      </div>
      <NativeSelect className="w-auto" value={sp.get("status") ?? ""} onChange={(e) => set("status", e.target.value)} aria-label="Status">
        <option value="">All statuses</option>
        <option value="lead">Lead</option>
        <option value="active">Active</option>
        <option value="inactive">Inactive</option>
        <option value="vip">VIP</option>
        <option value="do_not_contact">Do not contact</option>
      </NativeSelect>
      <NativeSelect className="w-auto" value={sp.get("wa") ?? ""} onChange={(e) => set("wa", e.target.value)} aria-label="WhatsApp consent">
        <option value="">WhatsApp: any</option>
        <option value="granted">WhatsApp consent</option>
        <option value="not_granted">No WhatsApp consent</option>
      </NativeSelect>
      <NativeSelect className="w-auto" value={sp.get("em") ?? ""} onChange={(e) => set("em", e.target.value)} aria-label="Email consent">
        <option value="">Email: any</option>
        <option value="granted">Email consent</option>
        <option value="not_granted">No email consent</option>
      </NativeSelect>
      {tags.length > 0 && (
        <NativeSelect className="w-auto" value={sp.get("tag") ?? ""} onChange={(e) => set("tag", e.target.value)} aria-label="Tag">
          <option value="">All tags</option>
          {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </NativeSelect>
      )}
      {countries.length > 0 && (
        <NativeSelect className="w-auto" value={sp.get("country") ?? ""} onChange={(e) => set("country", e.target.value)} aria-label="Country">
          <option value="">All countries</option>
          {countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </NativeSelect>
      )}
      <NativeSelect className="w-auto" value={sp.get("sort") ?? "newest"} onChange={(e) => set("sort", e.target.value === "newest" ? "" : e.target.value)} aria-label="Sort">
        <option value="newest">Newest first</option>
        <option value="oldest">Oldest first</option>
        <option value="name">Name A–Z</option>
        <option value="name_desc">Name Z–A</option>
        <option value="city">City</option>
        <option value="updated">Recently updated</option>
      </NativeSelect>
      {active && (
        <Button variant="ghost" size="sm" onClick={() => { setQ(""); router.push("/customers"); }}>
          <X /> Clear
        </Button>
      )}
      {active && canSaveSegment && (
        <Button variant="outline" size="sm" asChild>
          <Link href={`/segments/new?filters=${encodeURIComponent(filtersJson)}`}><Save /> Save as segment</Link>
        </Button>
      )}
    </div>
  );
}
