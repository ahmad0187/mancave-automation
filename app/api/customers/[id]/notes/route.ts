import { z } from "zod";
import { route, parseBody, intParam, ApiError } from "@/lib/api";
import { execute, queryOne } from "@/lib/db";

const schema = z.object({ body: z.string().trim().min(1, "Write a note first.").max(5000) });

export const POST = route<{ id: string }>("customers:edit", async ({ req, params, user }) => {
  const id = intParam(params.id);
  const { body } = await parseBody(req, schema);
  if (!(await queryOne("SELECT id FROM customers WHERE id = ?", [id]))) throw new ApiError(404, "Customer not found.");
  const res = await execute("INSERT INTO customer_notes (customer_id, user_id, body) VALUES (?, ?, ?)", [id, user.id, body]);
  return { id: res.insertId };
});
