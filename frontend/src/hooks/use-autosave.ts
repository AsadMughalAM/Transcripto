import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

export type SaveState = "idle" | "saving" | "saved" | "error";

/** Collects edits and saves them shortly after typing stops, or at once with flush(). */
export function useAutosave(jobId: string) {
  const pending = useRef(new Map<number, string>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const inFlight = useRef<Promise<void>>(Promise.resolve());
  const [state, setState] = useState<SaveState>("idle");

  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current);
    // Saves run in order, so an older edit can't overwrite a newer one.
    const save = inFlight.current.then(async () => {
      if (!pending.current.size) return;
      const batch = new Map(pending.current);
      pending.current.clear();
      try {
        await api.saveEdits(jobId, [...batch].map(([id, text]) => ({ id, text })));
        if (!pending.current.size) setState("saved");
      } catch (error) {
        for (const [id, text] of batch) if (!pending.current.has(id)) pending.current.set(id, text);
        setState("error");
        throw error;
      }
    });
    inFlight.current = save.catch(() => {});
    return save;
  }, [jobId]);

  const queue = useCallback(
    (id: number, text: string) => {
      pending.current.set(id, text);
      setState("saving");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush().catch(() => {}), 700);
    },
    [flush],
  );

  /** Forget unsaved edits, for when the transcript they belong to is being replaced. */
  const discard = useCallback(() => {
    clearTimeout(timer.current);
    pending.current.clear();
    setState("idle");
  }, []);

  useEffect(() => {
    const save = () => void flush().catch(() => {});
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [flush]);

  return { state, queue, flush, discard };
}
