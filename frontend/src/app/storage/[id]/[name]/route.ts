import { issueSignedToken, presignUrl } from "@vercel/blob";

const VALID_MS = 6 * 60 * 60 * 1000;

/** Sends the player to a temporary link. Knowing the job id is what grants access, as in the API. */
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string; name: string }> },
) {
  const { id, name } = await params;
  if (!/^[0-9a-f]{32}$/.test(id) || !/^(source\.[a-z0-9]{3,4}|preview\.mp4)$/.test(name))
    return new Response(null, { status: 404 });
  const scope = { pathname: `${id}/${name}`, validUntil: Date.now() + VALID_MS };
  const token = await issueSignedToken({ ...scope, operations: ["get"] });
  const { presignedUrl } = await presignUrl(token, {
    ...scope,
    operation: "get",
    access: "private",
  });
  return new Response(null, {
    status: 307,
    headers: { Location: presignedUrl, "Cache-Control": "private, no-store" },
  });
}
