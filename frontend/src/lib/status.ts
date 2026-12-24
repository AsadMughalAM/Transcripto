import type { Job, JobStatus } from "./types";

const LABELS: Record<JobStatus, string> = {
  queued: "Waiting",
  extracting_audio: "Extracting audio",
  detecting_language: "Detecting language",
  transcribing: "Transcribing",
  finalizing: "Finalizing",
  completed: "Completed",
  failed: "Failed",
};

export const statusLabel = (job: Job) => LABELS[job.status];

/** The stages a file goes through. Audio files have nothing to extract. */
export function stagesFor(job: Job): { key: string; label: string }[] {
  const keys: JobStatus[] = ["detecting_language", "transcribing", "finalizing", "completed"];
  if (job.media_type === "video") keys.unshift("extracting_audio");
  return [
    { key: "uploaded", label: "Uploading" },
    ...keys.map((key) => ({ key, label: LABELS[key] })),
  ];
}

export function languageLabel(job: Job): string | null {
  if (!job.language) return null;
  if (job.multilingual)
    return job.language_candidates
      .filter((c) => (c.confidence ?? 0) >= 0.15)
      .map((c) => c.name)
      .join(", ");
  const { name, confidence } = job.language;
  return confidence && !job.language_forced
    ? `${name} (${Math.round(confidence * 100)}% sure)`
    : name;
}
