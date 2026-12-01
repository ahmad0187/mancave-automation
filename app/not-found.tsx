import Link from "next/link";
import { AcceltorMark } from "@/components/brand";

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
      <AcceltorMark className="size-10" />
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="text-sm text-muted-foreground">The page you’re looking for doesn’t exist or was removed.</p>
      <Link href="/dashboard" className="text-sm text-primary hover:underline">Back to dashboard</Link>
    </div>
  );
}
