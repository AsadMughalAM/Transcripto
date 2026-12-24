import { startTransition, useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { forgetJob, knownJob, knownTranscript, rememberJob } from "@/lib/job-cache";
import { isActive, type Job, type Transcript } from "@/lib/types";

const EMPTY: Transcript = { segments: [], paragraphs: [] };

/** Follows a job: polls its status, then loads the transcript. */
export function useJob(id: string) {
  const [job, setJob] = useState<Job | null>(() => {
    // A finished job is only worth showing straight away together with its transcript.
    const known = knownJob(id);
    return known && (isActive(known) || knownTranscript(id)) ? known : null;
  });
  const [transcript, setTranscript] = useState<Transcript>(() => knownTranscript(id) ?? EMPTY);
  const [ready, setReady] = useState(() => {
    const known = knownJob(id);
    return !!known && !isActive(known) && !!knownTranscript(id);
  });
  const [error, setError] = useState<ApiError | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let finished = false;
    let shown = knownJob(id);

    async function poll() {
      let delay = 1000;
      try {
        const next = await api.job(id);
        if (!isActive(next) && !finished) {
          const result = await api.transcript(id);
          if (stopped) return;
          finished = true;
          // Swapping the whole view is animated; progress updates are not.
          startTransition(() => {
            setTranscript(result);
            setReady(true);
            setJob(next);
            setError(null);
          });
        } else {
          if (stopped) return;
          const apply = () => {
            setJob(next);
            setError(null);
          };
          if (shown) apply();
          else startTransition(apply);
        }
        shown = next;
        rememberJob(next);
        if (finished) {
          if (next.preview_status !== "pending" || !next.media_available) return;
          delay = 2000;
        }
      } catch (caught) {
        if (stopped) return;
        if (!(caught instanceof ApiError)) throw caught;
        startTransition(() => setError(caught));
        if (caught.status === 404) {
          forgetJob(id);
          return;
        }
        delay = 4000; // the server may be restarting; keep trying
      }
      if (!stopped) timer = setTimeout(poll, delay);
    }

    void poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id, run]);

  const retry = useCallback(
    async (language: string | null) => {
      const next = await api.retry(id, language);
      rememberJob(next);
      startTransition(() => {
        setReady(false);
        setTranscript(EMPTY);
        setJob(next);
        setRun((n) => n + 1);
      });
    },
    [id],
  );

  const setText = useCallback((segmentId: number, text: string) => {
    setTranscript((current) => ({
      ...current,
      segments: current.segments.map((s) =>
        s.id === segmentId ? { ...s, text, edited: true } : s,
      ),
    }));
  }, []);

  return { job, transcript, ready, error, retry, setText };
}
