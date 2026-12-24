import { extensionOf } from "./format";
import type { AppConfig, ExportFormat, Job, Transcript } from "./types";

const BASE = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, "");
const OFFLINE = "Can't reach the server. Check that it is running, then try again.";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function errorFrom(status: number, body: unknown): ApiError {
  const message = (body as { error?: { message?: string } } | null)?.error?.message;
  return new ApiError(message ?? `The server returned an error (${status}).`, status);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}/api${path}`, {
      cache: "no-store",
      ...init,
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
    });
  } catch {
    throw new ApiError(OFFLINE, 0);
  }
  if (!response.ok) throw errorFrom(response.status, await response.json().catch(() => null));
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const running = new Set<string>();

/** On serverless hosts nothing works in the background, so whoever is watching a job starts it. */
function runIfNeeded(job: Job): Job {
  if (job.needs_run && !running.has(job.id)) {
    running.add(job.id);
    void request<Job>(`/jobs/${job.id}/run`, { method: "POST" })
      .catch(() => {}) // the next status check sees that it is still waiting
      .finally(() => running.delete(job.id));
  }
  return job;
}

export const api = {
  config: () => request<AppConfig>("/config"),
  job: async (id: string) => runIfNeeded(await request<Job>(`/jobs/${id}`)),
  transcript: (id: string) => request<Transcript>(`/jobs/${id}/transcript`),
  saveEdits: (id: string, segments: { id: number; text: string }[]) =>
    request<void>(`/jobs/${id}/transcript`, {
      method: "PATCH",
      body: JSON.stringify({ segments }),
      keepalive: true, // lets the last edit finish if the page is closing
    }),
  retry: (id: string, language: string | null) =>
    request<Job>(`/jobs/${id}/retry`, { method: "POST", body: JSON.stringify({ language }) }),
  remove: (id: string) => request<void>(`/jobs/${id}`, { method: "DELETE" }),
  mediaUrl: (id: string) => `${BASE}/api/jobs/${id}/media`,
  exportUrl: (id: string, format: ExportFormat) => `${BASE}/api/jobs/${id}/export/${format}`,
};

/** Uploads a file and creates its job. */
export async function uploadFile(
  file: File,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<Job> {
  const name = encodeURIComponent(file.name);
  if (!(await api.config()).direct_upload)
    return (await send("POST", `${BASE}/api/jobs?filename=${name}`, file, onProgress, signal)) as Job;

  // Serverless functions can't receive large files, so the file goes straight to storage.
  const response = await fetch("/storage/upload", {
    method: "POST",
    body: JSON.stringify({ extension: extensionOf(file.name) }),
    signal,
  }).catch((error) => {
    throw signal.aborted ? error : new ApiError(OFFLINE, 0);
  });
  if (!response.ok) throw errorFrom(response.status, await response.json().catch(() => null));
  const target = (await response.json()) as { id: string; url: string };
  await send("PUT", target.url, file, onProgress, signal);
  return request<Job>(`/jobs/${target.id}/import?filename=${name}`, { method: "POST", signal });
}

/** Uses XMLHttpRequest because fetch can't report upload progress. The file is streamed from disk. */
function send(
  method: "POST" | "PUT",
  url: string,
  file: File,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    if (method === "POST") xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve(body);
      else reject(errorFrom(xhr.status, body));
    };
    xhr.onerror = () => reject(new ApiError(OFFLINE, 0));
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"));
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}
