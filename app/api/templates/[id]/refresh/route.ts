import { route, intParam } from "@/lib/api";
import { refreshTemplateStatus } from "@/lib/templates";

type P = { id: string };

/** Fetches the latest Meta review status for one template. */
export const POST = route<P>("templates:edit", async ({ params }) => refreshTemplateStatus(intParam(params.id)));
