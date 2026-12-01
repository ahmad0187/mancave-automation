"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, FileText, LayoutDashboard, Megaphone, Settings, Upload, Users, Filter, ScrollText, X } from "lucide-react";
import { AcceltorWordmark } from "@/components/brand";
import { cn } from "@/lib/utils";

export const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/imports", label: "Imports", icon: Upload },
  { href: "/segments", label: "Segments", icon: Filter },
  { href: "/templates", label: "Templates", icon: FileText },
  { href: "/campaigns", label: "Campaigns", icon: Megaphone },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/audit", label: "Audit log", icon: ScrollText, perm: "audit" },
  { href: "/settings", label: "Settings", icon: Settings, perm: "settings" },
] as const;

export function Sidebar({ workspace, canSettings, canAudit, open, onClose }: { workspace: string; canSettings: boolean; canAudit: boolean; open: boolean; onClose: () => void }) {
  const path = usePathname();
  const items = NAV.filter((n) => !("perm" in n) || (n.perm === "settings" ? canSettings : canAudit));
  return (
    <>
      <div className={cn("fixed inset-0 z-30 bg-black/40 lg:hidden", open ? "block" : "hidden")} onClick={onClose} />
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-sidebar text-sidebar-foreground transition-transform lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-5">
          <Link href="/dashboard" onClick={onClose}>
            <AcceltorWordmark />
          </Link>
          <button className="lg:hidden" onClick={onClose} aria-label="Close menu">
            <X className="size-5" />
          </button>
        </div>
        <div className="px-4 pt-4">
          <div className="rounded-lg border border-sidebar-border bg-sidebar-accent/60 px-3 py-2.5">
            <div className="text-[11px] font-medium uppercase tracking-wider text-sidebar-muted">Workspace</div>
            <div className="mt-0.5 flex items-center gap-2 font-semibold text-white">
              <span className="flex size-5 items-center justify-center rounded bg-white/10 text-[10px]">{workspace.slice(0, 2).toUpperCase()}</span>
              {workspace}
            </div>
          </div>
        </div>
        <nav className="mt-4 flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
          {items.map(({ href, label, icon: Icon }) => {
            const active = path === href || path.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                onClick={onClose}
                className={cn(
                  "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  active ? "bg-sidebar-accent text-white" : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-white",
                )}
              >
                <Icon className={cn("size-4", active ? "text-[color:oklch(0.75_0.14_215)]" : "")} />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className="border-t border-sidebar-border px-5 py-3 text-[11px] text-sidebar-muted">© Acceltor.net</div>
      </aside>
    </>
  );
}
