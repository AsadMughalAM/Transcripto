import { FileAudio, FileVideo, Languages, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/format";
import { languageLabel } from "@/lib/status";
import type { Job, Language } from "@/lib/types";

/** The recording and its player, along the bottom of the page. */
export function JobBar({
  job,
  unsure,
  player,
  onChangeLanguage,
  onDelete,
}: {
  job: Job;
  unsure?: Language;
  player: ReactNode;
  onChangeLanguage: () => void;
  onDelete: () => void;
}) {
  const Icon = job.media_type === "video" ? FileVideo : FileAudio;
  const details = [job.format.toUpperCase(), formatBytes(job.size_bytes), languageLabel(job)];
  const note =
    job.warning ??
    (unsure && job.media_available
      ? `This could also be ${unsure.name}. If the transcript looks wrong, change the language.`
      : null);
  return (
    <section
      aria-label="Recording"
      className="shrink-0 rounded-xl border bg-card px-4 py-3 shadow-xs"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)_auto]">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
            <Icon className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 title={job.filename} className="truncate text-sm font-semibold">
              <bdi>{job.filename}</bdi>
            </h1>
            <p className="truncate text-sm text-muted-foreground tabular-nums">
              {details.filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
        <div className="order-last col-span-2 min-w-0 lg:order-none lg:col-span-1">{player}</div>
        <div className="flex gap-2">
          {job.media_available && (
            <Button variant="outline" onClick={onChangeLanguage} aria-label="Change language">
              <Languages />
              <span className="hidden sm:max-lg:inline xl:inline">Change language</span>
            </Button>
          )}
          <Button variant="outline" size="icon" onClick={onDelete} aria-label="Delete transcript">
            <Trash2 />
          </Button>
        </div>
      </div>
      {note && <p className="mt-2 text-sm text-pretty text-muted-foreground">{note}</p>}
    </section>
  );
}
