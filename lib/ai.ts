import "server-only";
import { z } from "zod";
import { env, config } from "./env";
import { ApiError } from "./api";
import { fetchWithTimeout } from "./providers/types";

export const aiRequestSchema = z.object({
  action: z.enum(["whatsapp_message", "email_subject", "email_body", "rewrite", "shorten", "tone", "personalize", "variations"]),
  channel: z.enum(["whatsapp", "email"]).default("whatsapp"),
  brief: z.string().trim().max(2000).default(""),
  text: z.string().max(8000).default(""),
  tone: z.enum(["friendly", "professional", "playful", "urgent", "luxury", "casual"]).default("friendly"),
  count: z.number().int().min(1).max(5).default(3),
});

export type AiRequest = z.infer<typeof aiRequestSchema>;

const INSTRUCTIONS: Record<AiRequest["action"], string> = {
  whatsapp_message: "Write a short WhatsApp marketing message (under 600 characters) from the brief. Plain text, at most two emojis, a clear call to action.",
  email_subject: "Write email subject lines (under 60 characters each) from the brief. No spammy words, no ALL CAPS.",
  email_body: "Write a marketing email body in plain text paragraphs from the brief. Warm greeting, 2–4 short paragraphs, one clear call to action. Do not include an unsubscribe line — it is added automatically.",
  rewrite: "Rewrite the text to be clear and professional while keeping its meaning.",
  shorten: "Make the text noticeably shorter while keeping the key offer and call to action.",
  tone: "Rewrite the text in the requested tone, keeping the meaning and call to action.",
  personalize: "Add natural personalization using the variables {{first_name}} and, where it fits, {{city}}. Keep everything else the same.",
  variations: "Write distinct alternative versions of the text for A/B testing.",
};

/** Generates draft copy. Output is only ever returned to the editor for human review — never sent. */
export async function generateCopy(req: AiRequest): Promise<string[]> {
  const key = env().OPENAI_API_KEY;
  if (!key) throw new ApiError(503, "AI assistance is not configured. Set OPENAI_API_KEY to enable it.");
  if (!req.brief && !req.text) throw new ApiError(422, "Describe what you want, or paste text to work on.");
  const system = [
    "You are a copywriter for Man Cave, a men's grooming and lifestyle business, writing customer marketing messages.",
    "Only use facts given in the brief or text. Never invent prices, discounts, dates, addresses, or claims.",
    "You may use these personalization variables exactly as written: {{first_name}}, {{last_name}}, {{full_name}}, {{city}}. Do not invent other variables.",
    `Channel: ${req.channel}. Tone: ${req.tone}.`,
    INSTRUCTIONS[req.action],
    `Return JSON: {"variations": [string, ...]} with exactly ${req.count} item(s).`,
  ].join("\n");
  const user = [req.brief && `Brief:\n${req.brief}`, req.text && `Text:\n${req.text}`].filter(Boolean).join("\n\n");
  const res = await fetchWithTimeout(
    "https://api.openai.com/v1/chat/completions",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: config.openAiModel(),
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: { type: "json_object" },
      }),
    },
    45_000,
  ).catch((e) => {
    throw new ApiError(502, `Could not reach OpenAI: ${(e as Error).message}`);
  });
  const data = (await res.json().catch(() => ({}))) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } };
  if (!res.ok) throw new ApiError(502, `OpenAI error: ${data.error?.message ?? res.status}`);
  const content = data.choices?.[0]?.message?.content ?? "";
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new ApiError(502, "The AI response was not in the expected format. Try again.");
  }
  const result = z.object({ variations: z.array(z.string().min(1).max(10000)).min(1) }).safeParse(parsed);
  if (!result.success) throw new ApiError(502, "The AI response was not in the expected format. Try again.");
  return result.data.variations.slice(0, req.count).map((v) => v.trim());
}
