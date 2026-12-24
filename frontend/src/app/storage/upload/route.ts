import { issueSignedToken, presignUrl } from "@vercel/blob";
import { randomBytes } from "node:crypto";

const EXTENSIONS = "mp3 wav m4a aac flac ogg webm mp4 mov mkv avi".split(" ");
const MAX_BYTES = Number(process.env.MAX_UPLOAD_MB ?? 50) * 1024 * 1024;
const VALID_MS = 60 * 60 * 1000;

/** Gives the browser a one-time link to upload one file straight to Vercel Blob. */
export async function POST(request: Request) {
  const { extension } = (await request.json().catch(() => ({}))) as { extension?: string };
  if (!extension || !EXTENSIONS.includes(extension))
    return Response.json({ error: { message: "This file type isn't supported." } }, { status: 415 });

  const id = randomBytes(16).toString("hex");
  // MOV files with H.264 play in browsers when labelled as MP4. The backend uses the same name.
  const pathname = `${id}/source.${extension === "mov" ? "mp4" : extension}`;
  const scope = { pathname, maximumSizeInBytes: MAX_BYTES, validUntil: Date.now() + VALID_MS };
  const token = await issueSignedToken({ ...scope, operations: ["put"] });
  const { presignedUrl } = await presignUrl(token, {
    ...scope,
    operation: "put",
    access: "private",
    allowOverwrite: false,
    ttlDays: 2, // a safety net; the backend deletes media sooner
  });
  return Response.json({ id, url: presignedUrl });
}
