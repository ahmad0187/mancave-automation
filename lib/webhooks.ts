import "server-only";
import { applyTemplateStatusWebhook } from "./templates";
import { execute, queryOne } from "./db";
import { isStopMessage, optOut } from "./consent";
import { customerActivity } from "./audit";

type MsgStatus = "sent" | "delivered" | "read" | "failed" | "bounced" | "complained";

/** Records an event once. Returns false if it was already stored (duplicate delivery). */
async function recordEvent(provider: "whatsapp" | "resend", key: string, type: string, payload: unknown): Promise<number | null> {
  const res = await execute("INSERT IGNORE INTO webhook_events (provider, event_key, event_type, payload) VALUES (?, ?, ?, ?)", [
    provider,
    key.slice(0, 191),
    type.slice(0, 60),
    JSON.stringify(payload),
  ]);
  return res.affectedRows ? res.insertId : null;
}

async function markProcessed(id: number, error?: string) {
  await execute("UPDATE webhook_events SET processed_at = UTC_TIMESTAMP(), processing_error = ? WHERE id = ?", [error?.slice(0, 1000) ?? null, id]);
}

/**
 * Applies a delivery status to the message and its campaign recipient.
 * Statuses only move forward (sent → delivered → read); failures/bounces only
 * replace "sent"; complaints always win. Out-of-order events are therefore safe.
 */
async function applyStatus(provider: "whatsapp" | "resend", providerMessageId: string, status: MsgStatus, at: Date, error?: { code?: string; message?: string }) {
  const msg = await queryOne<{ id: number; campaign_recipient_id: number | null; customer_id: number | null }>(
    "SELECT id, campaign_recipient_id, customer_id FROM messages WHERE provider = ? AND provider_message_id = ?",
    [provider, providerMessageId],
  );
  if (!msg) return { matched: false };
  const allowedFrom: Record<MsgStatus, string[]> = {
    sent: [],
    delivered: ["sent"],
    read: ["sent", "delivered"],
    failed: ["sent"],
    bounced: ["sent", "delivered"],
    complained: ["sent", "delivered", "read"],
  };
  const from = allowedFrom[status];
  if (!from.length) return { matched: true };
  const tsCol = status === "delivered" ? "delivered_at" : status === "read" ? "read_at" : status === "complained" ? null : "failed_at";
  const ph = from.map(() => "?").join(", ");
  await execute(
    `UPDATE messages SET status = ?, ${tsCol ? `${tsCol} = ?,` : ""} error_code = COALESCE(?, error_code), error_message = COALESCE(?, error_message)
      ${status === "read" ? ", delivered_at = COALESCE(delivered_at, ?)" : ""}
      WHERE id = ? AND status IN (${ph})`,
    [status, ...(tsCol ? [at] : []), error?.code ?? null, error?.message?.slice(0, 1000) ?? null, ...(status === "read" ? [at] : []), msg.id, ...from],
  );
  if (msg.campaign_recipient_id) {
    await execute(
      `UPDATE campaign_recipients SET status = ?, ${tsCol ? `${tsCol} = ?,` : ""} last_error = COALESCE(?, last_error), last_error_code = COALESCE(?, last_error_code)
        ${status === "read" ? ", delivered_at = COALESCE(delivered_at, ?)" : ""}
        WHERE id = ? AND status IN (${ph})`,
      [status, ...(tsCol ? [at] : []), error?.message?.slice(0, 1000) ?? null, error?.code ?? null, ...(status === "read" ? [at] : []), msg.campaign_recipient_id, ...from],
    );
  }
  return { matched: true, customerId: msg.customer_id };
}

type WaStatus = { id: string; status: string; timestamp?: string; recipient_id?: string; errors?: { code?: number; title?: string; message?: string; error_data?: { details?: string } }[] };
type WaMessage = { id: string; from: string; timestamp?: string; type: string; text?: { body?: string }; button?: { text?: string; payload?: string }; interactive?: { button_reply?: { title?: string } } };
type WaTemplateStatus = { event?: string; message_template_id?: string | number; message_template_name?: string; message_template_language?: string; reason?: string };
type WaPayload = { object?: string; entry?: { id?: string; changes?: { field?: string; value?: { statuses?: WaStatus[]; messages?: WaMessage[] } & WaTemplateStatus }[] }[] };

export async function handleWhatsAppWebhook(payload: WaPayload) {
  const out = { statuses: 0, messages: 0, duplicates: 0, optOuts: 0 };
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field === "message_template_status_update" && change.value) {
        const v = change.value;
        const eventId = await recordEvent("whatsapp", `template:${v.message_template_id}:${v.event}:${entry.id ?? ""}`, `template.${String(v.event ?? "").toLowerCase()}`, v);
        if (!eventId) { out.duplicates++; continue; }
        try {
          const matched = await applyTemplateStatusWebhook(v);
          await markProcessed(eventId, matched ? undefined : "No matching local template");
        } catch (err) {
          await markProcessed(eventId, (err as Error).message);
        }
        continue;
      }
      if (change.field !== "messages" || !change.value) continue;
      for (const s of change.value.statuses ?? []) {
        const eventId = await recordEvent("whatsapp", `status:${s.id}:${s.status}`, `status.${s.status}`, s);
        if (!eventId) {
          out.duplicates++;
          continue;
        }
        try {
          const at = s.timestamp ? new Date(Number(s.timestamp) * 1000) : new Date();
          const map: Record<string, MsgStatus> = { sent: "sent", delivered: "delivered", read: "read", failed: "failed" };
          const st = map[s.status];
          if (st) {
            const err = s.errors?.[0];
            const r = await applyStatus("whatsapp", s.id, st, at, err ? { code: String(err.code ?? ""), message: [err.title, err.message, err.error_data?.details].filter(Boolean).join(" — ") } : undefined);
            await markProcessed(eventId, r.matched ? undefined : "No matching outbound message");
          } else await markProcessed(eventId, `Ignored status ${s.status}`);
          out.statuses++;
        } catch (err) {
          await markProcessed(eventId, (err as Error).message);
        }
      }
      for (const m of change.value.messages ?? []) {
        const eventId = await recordEvent("whatsapp", `message:${m.id}`, `message.${m.type}`, m);
        if (!eventId) {
          out.duplicates++;
          continue;
        }
        try {
          const from = `+${m.from.replace(/\D/g, "")}`;
          const text = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? `[${m.type}]`;
          const customer = await queryOne<{ id: number }>("SELECT id FROM customers WHERE whatsapp_number = ?", [from]);
          const at = m.timestamp ? new Date(Number(m.timestamp) * 1000) : new Date();
          await execute(
            `INSERT IGNORE INTO messages (channel, direction, provider, provider_message_id, customer_id, from_address, body, status, sent_at)
             VALUES ('whatsapp', 'inbound', 'whatsapp', ?, ?, ?, ?, 'received', ?)`,
            [m.id, customer?.id ?? null, from, text.slice(0, 60000), at],
          );
          if (customer) {
            await execute("UPDATE customers SET last_inbound_whatsapp_at = GREATEST(COALESCE(last_inbound_whatsapp_at, ?), ?) WHERE id = ?", [at, at, customer.id]);
            await customerActivity(customer.id, "whatsapp_inbound", `WhatsApp message received: ${text.slice(0, 200)}`);
          }
          if (isStopMessage(text) || m.button?.payload?.toUpperCase() === "STOP") {
            await optOut(customer?.id ?? null, "whatsapp", from, "opt_out", "Customer replied STOP on WhatsApp");
            out.optOuts++;
          }
          await markProcessed(eventId, customer ? undefined : "Message from unknown number");
          out.messages++;
        } catch (err) {
          await markProcessed(eventId, (err as Error).message);
        }
      }
    }
  }
  return out;
}

type ResendEvent = { type?: string; created_at?: string; data?: { email_id?: string; to?: string[]; bounce?: { type?: string; subType?: string; message?: string }; failed?: { reason?: string } } };

export async function handleResendWebhook(eventKey: string, ev: ResendEvent) {
  const eventId = await recordEvent("resend", eventKey, ev.type ?? "unknown", ev);
  if (!eventId) return { duplicate: true };
  try {
    const id = ev.data?.email_id;
    const at = ev.created_at ? new Date(ev.created_at) : new Date();
    if (!id) {
      await markProcessed(eventId, "No email_id in event");
      return { duplicate: false };
    }
    let note: string | undefined;
    switch (ev.type) {
      case "email.delivered":
        note = (await applyStatus("resend", id, "delivered", at)).matched ? undefined : "No matching message";
        break;
      case "email.bounced": {
        const permanent = !ev.data?.bounce?.type || /permanent/i.test(ev.data.bounce.type);
        const r = await applyStatus("resend", id, "bounced", at, { code: ev.data?.bounce?.type ?? "bounce", message: ev.data?.bounce?.message });
        if (permanent) {
          const to = ev.data?.to?.[0]?.toLowerCase();
          if (to) await optOut(r.customerId ?? null, "email", to, "bounced", `Hard bounce reported by Resend: ${ev.data?.bounce?.message ?? ""}`.slice(0, 255));
        }
        if (!r.matched) note = "No matching message";
        break;
      }
      case "email.complained": {
        const r = await applyStatus("resend", id, "complained", at);
        const to = ev.data?.to?.[0]?.toLowerCase();
        if (to) await optOut(r.customerId ?? null, "email", to, "complained", "Spam complaint reported by Resend");
        if (!r.matched) note = "No matching message";
        break;
      }
      case "email.failed":
        note = (await applyStatus("resend", id, "failed", at, { code: "failed", message: ev.data?.failed?.reason })).matched ? undefined : "No matching message";
        break;
      default:
        note = `Recorded only (${ev.type})`;
    }
    await markProcessed(eventId, note);
  } catch (err) {
    await markProcessed(eventId, (err as Error).message);
  }
  return { duplicate: false };
}
