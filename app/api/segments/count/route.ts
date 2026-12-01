import { z } from "zod";
import { route, parseBody } from "@/lib/api";
import { countSegment, segmentFiltersSchema } from "@/lib/segments";

const schema = z.object({ filters: segmentFiltersSchema });

/** Live customer count for a filter set, with eligibility per channel. */
export const POST = route("customers:view", async ({ req }) => {
  const { filters } = await parseBody(req, schema);
  return countSegment(filters);
});
