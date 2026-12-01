import { route, parseBody, intParam, ApiError } from "@/lib/api";
import { customerInputSchema, deleteCustomer, getCustomer, updateCustomer } from "@/lib/customers";
import { audit } from "@/lib/audit";

type P = { id: string };

export const GET = route<P>("customers:view", async ({ params }) => {
  const c = await getCustomer(intParam(params.id));
  if (!c) throw new ApiError(404, "Customer not found.");
  return c;
});

export const PUT = route<P>("customers:edit", async ({ req, params, user, meta }) => {
  const id = intParam(params.id);
  await updateCustomer(id, await parseBody(req, customerInputSchema), user.id);
  await audit({ userId: user.id, action: "customer.updated", entityType: "customer", entityId: id, meta });
  return { ok: true };
});

export const DELETE = route<P>("customers:delete", async ({ params, user, meta }) => {
  const id = intParam(params.id);
  await deleteCustomer(id);
  await audit({ userId: user.id, action: "customer.deleted", entityType: "customer", entityId: id, meta });
  return { ok: true };
});
