import { getMediaByPublicId } from "@/lib/media";

/**
 * Public image download. Meta fetches template header images from here when it
 * delivers a message, so this route needs no login; ids are random and unguessable.
 */
export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }) {
  const { file } = await ctx.params;
  const media = await getMediaByPublicId(file.replace(/\.(jpe?g|png)$/i, ""));
  if (!media) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(media.data), {
    headers: {
      "Content-Type": media.mime_type,
      "Content-Length": String(media.data.length),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
