"use client";

import { ArrowLeft, RotateCcw, Trash2, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Fade } from "@/components/fade";
import { JobBar } from "@/components/job-bar";
import { MediaStage, previewNote } from "@/components/media-stage";
import { PlayerControls } from "@/components/player-controls";
import { ProcessingPanel } from "@/components/processing-panel";
import { DeleteDialog, LanguageDialog } from "@/components/job-dialogs";
import { TranscriptEditor } from "@/components/transcript-editor";
import { Button, buttonVariants } from "@/components/ui/button";
import { useAutosave } from "@/hooks/use-autosave";
import { useJob } from "@/hooks/use-job";
import { api } from "@/lib/api";
import { formatBytes, formatTime } from "@/lib/format";
import { removeFromHistory } from "@/lib/history";
import { forgetJob } from "@/lib/job-cache";
import { languageLabel } from "@/lib/status";
import type { Job } from "@/lib/types";

export function JobView({ id }: { id: string }) {
  const router = useRouter();
  const { job, transcript, ready, error, retry, setText } = useJob(id);
  const autosave = useAutosave(id);
  const media = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [dialog, setDialog] = useState<"language" | "delete" | null>(null);

  if (!job) {
    return error ? (
      <Fade key="missing">
        <div className="m-auto py-20 text-center">
          <h1 className="text-xl font-semibold tracking-tight">
            {error.status === 404
              ? "This transcript doesn't exist"
              : "Couldn't load this transcript"}
          </h1>
          <p className="mx-auto mt-2 max-w-sm text-pretty text-muted-foreground">
            {error.status === 404
              ? "It may have been deleted, or the link is incomplete."
              : error.message}
          </p>
          <Link href="/" className={buttonVariants({ className: "mt-6" })}>
            Transcribe a file
          </Link>
        </div>
      </Fade>
    ) : (
      <Fade key="loading">
        <div
          className="mx-auto w-full max-w-3xl animate-in space-y-4 py-8 delay-300 fill-mode-backwards fade-in *:animate-pulse"
          role="status"
          aria-label="Loading transcript"
        >
          <div className="h-8 w-2/3 rounded-lg bg-muted" />
          <div className="h-4 w-1/3 rounded bg-muted" />
          <div className="h-64 rounded-xl bg-muted" />
        </div>
      </Fade>
    );
  }

  const seek = (seconds: number) => {
    const element = media.current;
    if (!element) return;
    element.currentTime = seconds;
    setTime(seconds);
    void element.play().catch(() => {}); // autoplay may be blocked; the seek still worked
  };

  const run = async (language: string | null) => {
    try {
      autosave.discard();
      await retry(language);
      setDialog(null);
    } catch (caught) {
      toast.error((caught as Error).message);
    }
  };

  const remove = async () => {
    try {
      autosave.discard();
      await api.remove(id);
      removeFromHistory(id);
      forgetJob(id);
      router.push("/");
    } catch (caught) {
      toast.error((caught as Error).message);
    }
  };

  const done = job.status === "completed";
  // Close calls happen with languages that sound alike, such as Urdu and Hindi.
  const unsure =
    job.language_forced || job.multilingual || !job.language?.confidence
      ? undefined
      : job.language_candidates.find(
          (c) => c.code !== job.language?.code && (c.confidence ?? 0) >= 0.2,
        );
  const showTranscript = done && ready;
  const video = job.media_type === "video";
  const back = (
    <Link
      href="/"
      className="inline-flex items-center gap-1.5 rounded text-sm text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      All transcripts
    </Link>
  );
  const info = (
    <>
      {back}
      <div className="mt-4 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0 max-w-full">
          <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
            <bdi>{job.filename}</bdi>
          </h1>
          <Details job={job} />
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label="Delete transcript"
            onClick={() => setDialog("delete")}
          >
            <Trash2 />
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error.message}
        </p>
      )}
      {job.warning && (
        <p className="mt-4 flex items-center gap-2 rounded-lg border bg-card px-4 py-3 text-sm">
          <TriangleAlert className="size-4 shrink-0" aria-hidden="true" /> {job.warning}
        </p>
      )}

      {job.status === "failed" ? (
        <div className="mt-8 rounded-xl border bg-card px-6 py-12 text-center shadow-xs">
          <h2 className="font-medium">Transcription failed</h2>
          <p role="alert" className="mx-auto mt-2 max-w-md text-pretty text-muted-foreground">
            {job.error}
          </p>
          {job.media_available && (
            <Button
              className="mt-6"
              onClick={() => run(job.language_forced ? (job.language?.code ?? null) : null)}
            >
              <RotateCcw /> Try again
            </Button>
          )}
        </div>
      ) : (
        <ProcessingPanel job={job} />
      )}
    </>
  );

  const stage = <MediaStage job={job} mediaRef={media} onTime={setTime} onPlaying={setPlaying} />;
  const editor = (
    <TranscriptEditor
      job={job}
      transcript={transcript}
      video={video ? stage : undefined}
      time={time}
      onSeek={job.preview_status === "ready" ? seek : undefined}
      onEdit={(segmentId, text) => {
        setText(segmentId, text);
        autosave.queue(segmentId, text);
      }}
      saveState={autosave.state}
      flush={autosave.flush}
    />
  );

  return (
    <>
      <Fade key={showTranscript ? "transcript" : job.status === "failed" ? "failed" : "processing"}>
        {showTranscript ? (
          // Fills the window between the header and footer; only the transcript scrolls.
          <div className="flex h-[calc(100dvh-6.25rem)] min-h-[28rem] flex-col gap-3 py-4">
            <div>{back}</div>
            {!video && stage}
            {editor}
            <JobBar
              job={job}
              unsure={unsure}
              player={
                !previewNote(job) && (
                  <PlayerControls
                    mediaRef={media}
                    time={time}
                    duration={job.duration ?? 0}
                    playing={playing}
                    video={video}
                    onTime={setTime}
                  />
                )
              }
              onChangeLanguage={() => setDialog("language")}
              onDelete={() => setDialog("delete")}
            />
          </div>
        ) : (
          <div className="mx-auto w-full max-w-3xl py-8 sm:py-12">{info}</div>
        )}
      </Fade>

      <LanguageDialog
        job={job}
        open={dialog === "language"}
        onOpenChange={(open) => setDialog(open ? "language" : null)}
        hasEdits={transcript.segments.some((s) => s.edited)}
        onConfirm={run}
      />
      <DeleteDialog
        open={dialog === "delete"}
        onOpenChange={(open) => setDialog(open ? "delete" : null)}
        onConfirm={remove}
      />
    </>
  );
}

function Details({ job }: { job: Job }) {
  const items: [string, string | null][] = [
    ["Duration", job.duration ? formatTime(job.duration) : null],
    ["Language", languageLabel(job)],
    ["Format", job.format.toUpperCase()],
    ["Size", formatBytes(job.size_bytes)],
  ];
  return (
    <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-sm">
      {items.map(
        ([label, value]) =>
          value && (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="mt-0.5 font-medium tabular-nums">{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}
