"use client";
import { render, textToHtml, SAMPLE_DATA, type PersonalizationData } from "@/lib/personalize";

export function WhatsAppBubble({ text, header, imageUrl, hasImage }: { text: string; header?: string; imageUrl?: string; hasImage?: boolean }) {
  return (
    <div className="rounded-xl bg-[#e5ddd5] p-4 dark:bg-[#0b141a]">
      <div className="max-w-[85%] rounded-lg rounded-tl-none bg-white p-3 text-sm shadow-sm dark:bg-[#202c33] dark:text-[#e9edef]">
        {header && <p className="mb-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">{header}</p>}
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt="Header image" className="mb-2 max-h-64 w-full rounded-md object-cover" />
        ) : hasImage ? (
          <div className="mb-2 flex h-32 items-center justify-center rounded-md bg-black/10 text-xs opacity-70">Image</div>
        ) : null}
        <p className="whitespace-pre-wrap break-words">{text || <span className="opacity-50">Message preview</span>}</p>
        <p className="mt-1 text-right text-[10px] opacity-50">12:00</p>
      </div>
    </div>
  );
}

/** Renders the email in a sandboxed iframe (no scripts, no same-origin access). */
export function EmailPreview({ subject, body, html, data = SAMPLE_DATA, fromName }: { subject: string; body: string; html: string; data?: PersonalizationData; fromName?: string }) {
  const content = html.trim() ? render(html, data, { html: true }) : textToHtml(render(body, data));
  const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>body{margin:0;padding:20px;font:15px/1.6 Arial,sans-serif;color:#111827;background:#fff}</style></head><body>${content}<div style="margin-top:28px;padding-top:12px;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280">Unsubscribe link and postal address are added automatically.</div></body></html>`;
  return (
    <div className="overflow-hidden rounded-lg border">
      <div className="border-b bg-muted/50 px-4 py-2 text-sm">
        <div className="text-xs text-muted-foreground">From: {fromName ?? "Man Cave"}</div>
        <div className="font-medium">{render(subject, data) || <span className="opacity-50">Subject</span>}</div>
      </div>
      <iframe title="Email preview" sandbox="" srcDoc={doc} className="h-[420px] w-full bg-white" />
    </div>
  );
}

export function renderPositional(body: string, mapping: string[], data: PersonalizationData = SAMPLE_DATA) {
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (_, n) => {
    const key = mapping[Number(n) - 1] as keyof PersonalizationData | undefined;
    return key ? String(data[key] ?? "") || "-" : `{{${n}}}`;
  });
}
