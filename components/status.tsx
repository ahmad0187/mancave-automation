import { Badge } from "@/components/ui/badge";

type V = "default" | "secondary" | "success" | "warning" | "destructive" | "outline" | "muted";

const CAMPAIGN: Record<string, [string, V]> = {
  draft: ["Draft", "muted"],
  scheduled: ["Scheduled", "default"],
  queued: ["Queued", "default"],
  running: ["Sending", "warning"],
  paused: ["Paused", "secondary"],
  completed: ["Completed", "success"],
  cancelled: ["Cancelled", "muted"],
  failed: ["Failed", "destructive"],
};

const RECIPIENT: Record<string, [string, V]> = {
  pending: ["Pending", "muted"],
  processing: ["Sending", "warning"],
  retry: ["Retry scheduled", "warning"],
  sent: ["Accepted", "default"],
  delivered: ["Delivered", "success"],
  read: ["Read", "success"],
  failed: ["Failed", "destructive"],
  bounced: ["Bounced", "destructive"],
  complained: ["Complaint", "destructive"],
  skipped: ["Excluded", "secondary"],
  cancelled: ["Cancelled", "muted"],
  simulated: ["Simulated", "outline"],
  received: ["Received", "secondary"],
};

export function CampaignStatus({ status }: { status: string }) {
  const [label, v] = CAMPAIGN[status] ?? [status, "muted"];
  return <Badge variant={v}>{label}</Badge>;
}

export function RecipientStatus({ status }: { status: string }) {
  const [label, v] = RECIPIENT[status] ?? [status, "muted"];
  return <Badge variant={v}>{label}</Badge>;
}

export function ConsentBadge({ status, optedOut }: { status: string | null | undefined; optedOut?: boolean }) {
  if (optedOut) return <Badge variant="destructive">Opted out</Badge>;
  if (status === "granted") return <Badge variant="success">Consent</Badge>;
  if (status === "revoked") return <Badge variant="secondary">Revoked</Badge>;
  return <Badge variant="muted">No consent</Badge>;
}

export function ChannelBadge({ channel }: { channel: string }) {
  return <Badge variant={channel === "whatsapp" ? "success" : "default"}>{channel === "whatsapp" ? "WhatsApp" : "Email"}</Badge>;
}

const CUSTOMER_STATUS: Record<string, string> = { lead: "Lead", active: "Active", inactive: "Inactive", vip: "VIP", do_not_contact: "Do not contact" };
export function customerStatusLabel(s: string) {
  return CUSTOMER_STATUS[s] ?? s;
}
