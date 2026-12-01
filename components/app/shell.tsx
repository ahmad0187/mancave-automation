"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Menu, Moon, Sun, UserCircle2, KeyRound } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { Sidebar } from "./sidebar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/client/api";

type Props = {
  user: { name: string; email: string; roleLabel: string };
  workspace: string;
  canSettings: boolean;
  canAudit: boolean;
  simulation: { whatsapp: boolean; email: boolean };
  children: React.ReactNode;
};

export function AppShell({ user, workspace, canSettings, canAudit, simulation, children }: Props) {
  const [open, setOpen] = useState(false);
  const router = useRouter();

  async function logout() {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } finally {
      router.push("/login");
      router.refresh();
    }
  }
  function toggleTheme() {
    const dark = document.documentElement.classList.toggle("dark");
    try {
      localStorage.setItem("ao-theme", dark ? "dark" : "light");
    } catch {
      /* storage unavailable */
    }
    toast.success(dark ? "Dark theme on" : "Light theme on");
  }
  const initials = user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

  return (
    <div className="min-h-screen">
      <Sidebar workspace={workspace} canSettings={canSettings} canAudit={canAudit} open={open} onClose={() => setOpen(false)} />
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur sm:px-6">
          <button className="lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu className="size-5" />
          </button>
          <div className="hidden text-sm text-muted-foreground sm:block">
            <span className="font-medium text-foreground">{workspace}</span> · Customer outreach
          </div>
          <div className="ml-auto flex items-center gap-2">
            {(simulation.whatsapp || simulation.email) && (
              <Link href={canSettings ? "/settings?tab=integrations" : "#"}>
                <Badge variant="warning" title="Provider credentials missing — sends are simulated">
                  Simulation: {[simulation.whatsapp && "WhatsApp", simulation.email && "Email"].filter(Boolean).join(" + ")}
                </Badge>
              </Link>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger className="flex items-center gap-2 rounded-full p-1 pr-2 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/40">
                <span className="brand-gradient flex size-8 items-center justify-center rounded-full text-xs font-semibold text-white">{initials || "A"}</span>
                <span className="hidden text-sm font-medium md:block">{user.name}</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>
                  <div className="font-medium">{user.name}</div>
                  <div className="text-xs font-normal text-muted-foreground">{user.email}</div>
                  <div className="mt-1 text-xs font-normal text-muted-foreground">{user.roleLabel} · {workspace}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => router.push("/settings?tab=profile")}>
                  <UserCircle2 /> Profile
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => router.push("/settings?tab=security")}>
                  <KeyRound /> Change password
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={toggleTheme}>
                  <Sun className="dark:hidden" />
                  <Moon className="hidden dark:block" /> Toggle theme
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={logout} className="text-destructive focus:text-destructive">
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
