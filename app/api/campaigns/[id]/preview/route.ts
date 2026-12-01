import { route, intParam, ApiError } from "@/lib/api";
import { getCampaign, previewCampaign } from "@/lib/campaigns";
import { queryOne } from "@/lib/db";
import { customerToData, SAMPLE_DATA } from "@/lib/personalize";

export const GET = route<{ id: string }>("campaigns:view", async ({ req, params }) => {
  const c = await getCampaign(intParam(params.id));
  if (!c) throw new ApiError(404, "Campaign not found.");
  const customerId = Number(req.nextUrl.searchParams.get("customerId") || 0);
  let data = SAMPLE_DATA;
  if (customerId > 0) {
    const row = await queryOne<Record<string, string | null>>("SELECT first_name, last_name, full_name, email, phone, whatsapp_number, city FROM customers WHERE id = ?", [customerId]);
    if (row) data = { ...customerToData(row), unsubscribe_url: "#unsubscribe-preview" };
  }
  return previewCampaign(c, data);
});
