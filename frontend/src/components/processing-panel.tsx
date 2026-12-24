import { Check, Loader2 } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { formatTime } from "@/lib/format";
import { stagesFor } from "@/lib/status";
import type { Job } from "@/lib/types";
import { cn } from "@/lib/utils";

export function ProcessingPanel({ job }: { job: Job }) {
  const stages = stagesFor(job);
  const queued = job.status === "queued";
  const current = queued ? 1 : stages.findIndex((s) => s.key === job.status);
  const percent = Math.round(job.progress * 100);

  let message = "You can leave this page. Processing continues in the background.";
  if (job.detail) message = job.detail;
  else if (queued) message = "Waiting for the files ahead of this one.";
  else if (job.status === "transcribing" && job.duration)
    message = `${formatTime(job.processed_seconds)} of ${formatTime(job.duration)} transcribed`;

  return (
    <section
      className="mt-8 rounded-xl border bg-card p-5 shadow-xs sm:p-6"
      aria-label="Processing status"
    >
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-medium" aria-live="polite">
          {queued ? "Waiting" : stages[current]?.label}
        </h2>
        <span className="text-sm text-muted-foreground tabular-nums">{percent}%</span>
      </div>
      <Progress
        value={percent}
        aria-label="Transcription progress"
        className="mt-3 [&_[data-slot=progress-indicator]]:bg-brand [&_[data-slot=progress-indicator]]:duration-700"
      />
      <p className="mt-3 text-sm text-muted-foreground tabular-nums">{message}</p>
      <ol className="mt-6 flex flex-col gap-3 border-t pt-5 text-sm sm:flex-row sm:flex-wrap sm:gap-x-6">
        {stages.map((stage, index) => {
          const done = index < current;
          const active = index === current && !queued;
          return (
            <li
              key={stage.key}
              aria-current={active ? "step" : undefined}
              className={cn(
                "flex items-center gap-2 transition-colors",
                active ? "font-medium" : done ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {done ? (
                <Check className="size-4 text-brand" aria-label="Done" />
              ) : active ? (
                <Loader2 className="size-4 animate-spin text-brand" aria-hidden="true" />
              ) : (
                <span
                  className="mx-1 size-2 rounded-full border border-foreground/30"
                  aria-hidden="true"
                />
              )}
              {stage.label}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
