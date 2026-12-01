import { route, parseBody } from "@/lib/api";
import { createCustomer, customerInputSchema, listCustomers } from "@/lib/customers";
import { segmentFiltersSchema } from "@/lib/segments";
import { audit } from "@/lib/audit";

export const GET = route("customers:view", async ({ req }) => {
  const sp = req.nextUrl.searchParams;
  const filters = segmentFiltersSchema.parse(JSON.parse(sp.get("filters") || "{}"));
  return listCustomers(filters, { sort: sp.get("sort") ?? undefined, page: Number(sp.get("page") || 1), pageSize: Number(sp.get("pageSize") || 25) });
});

export const POST = route("customers:edit", async ({ req, user, meta }) => {
  const input = await parseBody(req, customerInputSchema);
  const id = await createCustomer(input, user.id);
  await audit({ userId: user.id, action: "customer.created", entityType: "customer", entityId: id, meta });
  return { id };
});
