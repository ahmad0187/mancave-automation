import "server-only";
import crypto from "node:crypto";
import type { ResultSetHeader } from "mysql2";
import { pool, queryOne } from "./db";
import { ApiError } from "./api";
import { config } from "./env";

/** WhatsApp image headers: JPEG or PNG, at most 5 MB. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export type MediaAsset = { id: number; public_id: string; file_name: string; mime_type: string; size_bytes: number };

function sniff(buf: Buffer): "image/jpeg" | "image/png" | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  return null;
}

export async function saveImage(fileName: string, buf: Buffer, userId: number): Promise<MediaAsset & { url: string }> {
  if (buf.length > MAX_IMAGE_BYTES) throw new ApiError(413, "WhatsApp images can be at most 5 MB.");
  const mime = sniff(buf);
  if (!mime) throw new ApiError(415, "Use a JPG or PNG image — WhatsApp doesn't accept other image formats.");
  const publicId = crypto.randomBytes(16).toString("hex");
  const name = (fileName || "image").replace(/[^\w.\- ()]/g, "_").slice(0, 200);
  // Prepared statement: the image travels as raw bytes, not hex text twice its size.
  const [res] = await pool().execute<ResultSetHeader>(
    "INSERT INTO media_assets (public_id, file_name, mime_type, size_bytes, data, created_by) VALUES (?, ?, ?, ?, ?, ?)",
    [publicId, name, mime, buf.length, buf, userId],
  );
  const asset = { id: res.insertId, public_id: publicId, file_name: name, mime_type: mime, size_bytes: buf.length };
  return { ...asset, url: mediaUrl(asset) };
}

export async function getMedia(id: number): Promise<MediaAsset | null> {
  return queryOne<MediaAsset>("SELECT id, public_id, file_name, mime_type, size_bytes FROM media_assets WHERE id = ?", [id]);
}

export async function getMediaData(id: number): Promise<(MediaAsset & { data: Buffer }) | null> {
  return queryOne<MediaAsset & { data: Buffer }>("SELECT id, public_id, file_name, mime_type, size_bytes, data FROM media_assets WHERE id = ?", [id]);
}

export async function getMediaByPublicId(publicId: string): Promise<{ mime_type: string; data: Buffer } | null> {
  if (!/^[a-f0-9]{32}$/.test(publicId)) return null;
  return queryOne<{ mime_type: string; data: Buffer }>("SELECT mime_type, data FROM media_assets WHERE public_id = ?", [publicId]);
}

/** Public URL Meta downloads the image from when it delivers a message. */
export function mediaUrl(a: Pick<MediaAsset, "public_id" | "mime_type">): string {
  return `${config.appUrl()}/api/media/${a.public_id}.${a.mime_type === "image/png" ? "png" : "jpg"}`;
}
