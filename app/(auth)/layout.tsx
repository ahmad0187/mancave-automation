import { AcceltorWordmark } from "@/components/brand";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-sidebar p-10 text-white lg:flex lg:flex-col">
        <div className="absolute -top-40 -right-40 size-[520px] rounded-full brand-gradient opacity-25 blur-3xl" />
        <div className="absolute -bottom-48 -left-24 size-[420px] rounded-full bg-[oklch(0.55_0.2_266)] opacity-20 blur-3xl" />
        <AcceltorWordmark className="relative" />
        <div className="relative mt-auto max-w-md space-y-4">
          <h2 className="text-3xl font-semibold leading-tight">Consent-first WhatsApp and email campaigns that customers actually want.</h2>
          <p className="text-sidebar-foreground/80">Import customers, build segments, and send personalised messages through official Meta and Resend APIs, with delivery tracking you can trust.</p>
          <ul className="space-y-2 text-sm text-sidebar-foreground/80">
            <li>• Consent and opt-outs enforced at every send</li>
            <li>• Real delivery status from provider webhooks</li>
            <li>• Built for the Man Cave team</li>
          </ul>
        </div>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <AcceltorWordmark tone="dark" className="mb-8 lg:hidden" />
          {children}
        </div>
      </div>
    </div>
  );
}
