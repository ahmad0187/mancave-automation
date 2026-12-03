import { route, ApiError } from "@/lib/api";
import { saveImage, MAX_IMAGE_BYTES } from "@/lib/media";

/** Uploads an image for a WhatsApp template header. */
export const POST = route("templates:edit", async ({ req, user }) => {
  if (Number(req.headers.get("content-length") || 0) > MAX_IMAGE_BYTES + 64 * 1024) throw new ApiError(413, "WhatsApp images can be at most 5 MB.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!file || typeof file === "string") throw new ApiError(400, "Choose a JPG or PNG image.");
  const asset = await saveImage(file.name, Buffer.from(await file.arrayBuffer()), user.id);
  return { id: asset.id, url: asset.url, file_name: asset.file_name };
});
