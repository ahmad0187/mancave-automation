"use client";
import { useState } from "react";
import { Sparkles, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, NativeSelect, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { api } from "@/lib/client/api";

type Target = { key: string; label: string };

/**
 * AI copy assistant. It only returns drafts; the administrator chooses what to
 * insert, reviews it in the editor, and sending always needs a separate launch.
 */
export function AiAssistant({ channel, currentText, targets, onUse, enabled, configured }: { channel: "whatsapp" | "email"; currentText: string; targets: Target[]; onUse: (target: string, text: string) => void; enabled: boolean; configured: boolean }) {
  const [action, setAction] = useState(channel === "email" ? "email_body" : "whatsapp_message");
  const [brief, setBrief] = useState("");
  const [tone, setTone] = useState("friendly");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<string[]>([]);
  if (!enabled || !configured) {
    return (
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><Sparkles className="size-4 text-primary" /> AI writing assistant</CardTitle></CardHeader>
        <CardContent><p className="text-sm text-muted-foreground">{!configured ? "Add OPENAI_API_KEY to enable AI drafts. Everything else works without it." : "AI assistance is turned off in Settings."}</p></CardContent>
      </Card>
    );
  }
  const needsText = ["rewrite", "shorten", "tone", "personalize", "variations"].includes(action);
  async function go() {
    setBusy(true);
    try {
      const r = await api<{ variations: string[] }>("/api/ai/generate", { body: { action, channel, brief, text: needsText ? currentText : "", tone, count: action === "email_subject" || action === "variations" ? 3 : 2 } });
      setOut(r.variations);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Sparkles className="size-4 text-primary" /> AI writing assistant</CardTitle>
        <CardDescription>Drafts only — review every word. Nothing is sent automatically.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <Field label="What do you want?">
          <NativeSelect value={action} onChange={(e) => setAction(e.target.value)}>
            {channel === "whatsapp" ? <option value="whatsapp_message">Write a WhatsApp message</option> : <><option value="email_subject">Suggest subject lines</option><option value="email_body">Write email content</option></>}
            <option value="rewrite">Rewrite current text professionally</option>
            <option value="shorten">Make current text shorter</option>
            <option value="tone">Change tone of current text</option>
            <option value="personalize">Add personalization</option>
            <option value="variations">Variations of current text</option>
          </NativeSelect>
        </Field>
        <Field label="Tone">
          <NativeSelect value={tone} onChange={(e) => setTone(e.target.value)}>
            {["friendly", "professional", "playful", "urgent", "luxury", "casual"].map((t) => <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>)}
          </NativeSelect>
        </Field>
        {!needsText && (
          <Field label="Brief" hint="Facts only: offer, dates, branch. The AI won’t invent details.">
            <Textarea rows={3} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="20% off beard trims this weekend at all Lahore branches, book on WhatsApp" maxLength={2000} />
          </Field>
        )}
        {needsText && !currentText.trim() && <Alert tone="info">Write some text in the editor first.</Alert>}
        <Button onClick={go} loading={busy} disabled={needsText ? !currentText.trim() : !brief.trim()}><Sparkles /> Generate</Button>
        {out.map((v, i) => (
          <div key={i} className="rounded-lg border bg-muted/40 p-3 text-sm">
            <p className="whitespace-pre-wrap">{v}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {targets.map((t) => <Button key={t.key} size="sm" variant="outline" onClick={() => { onUse(t.key, v); toast.success(`Inserted into ${t.label.toLowerCase()} — review before saving`); }}>Use as {t.label.toLowerCase()}</Button>)}
              <Button size="sm" variant="ghost" onClick={() => navigator.clipboard?.writeText(v)}><Copy /> Copy</Button>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
