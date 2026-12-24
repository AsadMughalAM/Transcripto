import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/api";
import type { Job, Language } from "@/lib/types";

interface DialogState {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Runs an action once, keeping the button disabled until it settles. */
function useBusy() {
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    await action();
    setBusy(false);
  };
  return [busy, run] as const;
}

export function LanguageDialog({
  job,
  hasEdits,
  onConfirm,
  ...state
}: DialogState & {
  job: Job;
  hasEdits: boolean;
  onConfirm: (language: string | null) => Promise<void>;
}) {
  const [languages, setLanguages] = useState<Language[]>([]);
  const [selected, setSelected] = useState("");
  const [busy, run] = useBusy();

  useEffect(() => {
    if (state.open)
      api.config().then(
        (config) => setLanguages(config.languages),
        () => {},
      );
  }, [state.open]);

  const likely = job.language_candidates.filter((c) => c.code !== job.language?.code);
  return (
    <Dialog {...state}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change the spoken language</DialogTitle>
          <DialogDescription>
            Pick the language you hear if detection got it wrong. The file is transcribed again in
            that language. It isn&apos;t translated.
          </DialogDescription>
        </DialogHeader>
        <label className="text-sm font-medium" htmlFor="language">
          Spoken language
        </label>
        <select
          id="language"
          value={selected}
          onChange={(event) => setSelected(event.target.value)}
          className="-mt-2 h-9 w-full rounded-lg border bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <option value="">Detect automatically</option>
          {likely.length > 0 && (
            <optgroup label="Also likely">
              {likely.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="All languages">
            {languages
              .filter((l) => !likely.some((c) => c.code === l.code))
              .map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
          </optgroup>
        </select>
        {hasEdits && (
          <p className="text-sm text-destructive">
            This replaces the transcript, including your edits.
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => state.onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={busy} onClick={() => run(() => onConfirm(selected || null))}>
            Transcribe again
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DeleteDialog({
  onConfirm,
  ...state
}: DialogState & { onConfirm: () => Promise<void> }) {
  const [busy, run] = useBusy();
  return (
    <Dialog {...state}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete this transcript?</DialogTitle>
          <DialogDescription>
            The media file and its transcript are removed from the server. This can&apos;t be
            undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => state.onOpenChange(false)}>
            Keep it
          </Button>
          <Button variant="destructive" disabled={busy} onClick={() => run(onConfirm)}>
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
