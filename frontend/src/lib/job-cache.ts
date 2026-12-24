import { api } from "./api";
import type { Job, Transcript } from "./types";

/**
 * Jobs already seen in this visit. A page can start from these at once instead of flashing a
 * loading state, then refresh from the server. Always empty on the server and on first load.
 */
const jobs = new Map<string, Job>();
const transcripts = new Map<string, Transcript>();

export const rememberJob = (job: Job) => void jobs.set(job.id, job);
export function forgetJob(id: string) {
  jobs.delete(id);
  transcripts.delete(id);
}
export const knownJob = (id: string) => jobs.get(id);
export const knownJobs = (): Record<string, Job> => Object.fromEntries(jobs);

/** Loads a finished transcript as soon as someone is about to open it. */
export function preloadTranscript(job: Job) {
  if (job.status !== "completed") return;
  api.transcript(job.id).then(
    (transcript) => transcripts.set(job.id, transcript),
    () => {}, // opening the page will report any problem
  );
}
export const knownTranscript = (id: string) => transcripts.get(id);
