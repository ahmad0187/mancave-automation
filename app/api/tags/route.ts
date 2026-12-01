import { route } from "@/lib/api";
import { query } from "@/lib/db";

export const GET = route("customers:view", async () => {
  return { tags: await query("SELECT t.id, t.name, COUNT(ct.customer_id) AS customers FROM tags t LEFT JOIN customer_tags ct ON ct.tag_id = t.id GROUP BY t.id ORDER BY t.name") };
});
