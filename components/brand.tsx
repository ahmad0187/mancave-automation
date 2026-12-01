import { cn } from "@/lib/utils";

/** Acceltor mark: a forward-leaning double chevron ("accelerate"). */
export function AcceltorMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8", className)} aria-hidden="true">
      <defs>
        <linearGradient id="acc-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="oklch(0.62 0.2 266)" />
          <stop offset="1" stopColor="oklch(0.7 0.16 215)" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8" fill="url(#acc-g)" />
      <path d="M9 9.5 15.5 16 9 22.5" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M16.5 9.5 23 16l-6.5 6.5" fill="none" stroke="white" strokeOpacity=".65" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function AcceltorWordmark({ className, tone = "light" }: { className?: string; tone?: "light" | "dark" }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <AcceltorMark />
      <div className="leading-tight">
        <div className={cn("text-[15px] font-semibold tracking-tight", tone === "light" ? "text-white" : "text-foreground")}>
          Acceltor<span className="text-[color:oklch(0.72_0.15_215)]">.net</span>
        </div>
        <div className={cn("text-[11px] font-medium uppercase tracking-[0.14em]", tone === "light" ? "text-sidebar-muted" : "text-muted-foreground")}>Outreach</div>
      </div>
    </div>
  );
}
