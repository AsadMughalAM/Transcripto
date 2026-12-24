"use client";

import { FileAudio, FileVideo, TriangleAlert, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { api, ApiError, uploadFile } from "@/lib/api";
import { extensionOf, formatBytes, formatTime, readDuration } from "@/lib/format";
import { addToHistory, removeFromHistory, useHistory } from "@/lib/history";
import { knownJobs, preloadTranscript, rememberJob } from "@/lib/job-cache";
import { statusLabel } from "@/lib/status";
import { type AppConfig, isActive, type Job } from "@/lib/types";
import { cn } from "@/lib/utils";

interface UploadItem {
  key: string;
  file: File;
  duration: number | null;
  progress: number;
  state: "waiting" | "uploading" | "opening" | "error";
  error?: string;
}

const FALLBACK_MAX_BYTES = 50 * 1024 * 1024;
const FALLBACK_EXTENSIONS = "mp3 wav m4a aac flac ogg webm mp4 mov mkv avi".split(" ");

export function Dashboard() {
  const router = useRouter();
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [offline, setOffline] = useState(false);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const queue = useRef<UploadItem[]>([]);
  const running = useRef(false);
  const aborters = useRef(new Map<string, AbortController>());
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    api.config().then(setConfig, () => setOffline(true));
    const active = aborters.current;
    return () => {
      mounted.current = false;
      active.forEach((aborter) => aborter.abort());
    };
  }, []);

  const uploading = uploads.some((u) => u.state === "waiting" || u.state === "uploading");
  useEffect(() => {
    if (!uploading) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploading]);

  const patch = useCallback((key: string, change: Partial<UploadItem>) => {
    setUploads((all) => all.map((u) => (u.key === key ? { ...u, ...change } : u)));
  }, []);

  /** Uploads one file at a time, so a batch doesn't compete with itself for bandwidth. */
  const drain = useCallback(
    async (openWhenDone: boolean) => {
      if (running.current) return;
      running.current = true;
      while (queue.current.length && mounted.current) {
        const item = queue.current.shift()!;
        const aborter = new AbortController();
        aborters.current.set(item.key, aborter);
        patch(item.key, { state: "uploading" });
        try {
          const job = await uploadFile(
            item.file,
            (progress) => patch(item.key, { progress }),
            aborter.signal,
          );
          rememberJob(job);
          addToHistory(job.id);
          if (openWhenDone && !queue.current.length && mounted.current) {
            // Keep the row until the next page is ready, so nothing disappears in between.
            patch(item.key, { state: "opening" });
            router.push(`/t/${job.id}`);
          } else {
            setUploads((all) => all.filter((u) => u.key !== item.key));
          }
        } catch (error) {
          if (error instanceof ApiError) patch(item.key, { state: "error", error: error.message });
          else setUploads((all) => all.filter((u) => u.key !== item.key));
        } finally {
          aborters.current.delete(item.key);
        }
      }
      running.current = false;
    },
    [patch, router],
  );

  const addFiles = useCallback(
    (files: File[]) => {
      if (!files.length) return;
      const allowed = config
        ? [...config.audio_extensions, ...config.video_extensions]
        : FALLBACK_EXTENSIONS;
      const maxBytes = config?.max_upload_bytes ?? FALLBACK_MAX_BYTES;
      const items = files.map((file): UploadItem => {
        let error: string | undefined;
        if (!allowed.includes(extensionOf(file.name)))
          error = "This file type isn't supported. Upload an audio or video file.";
        else if (file.size === 0) error = "This file is empty.";
        else if (file.size > maxBytes)
          error = `This file is ${Math.ceil(file.size / 104857.6) / 10} MB. The limit is ${formatBytes(maxBytes)}, so trim or compress it, then add it again.`;
        return {
          key: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
          file,
          duration: null,
          progress: 0,
          state: error ? "error" : "waiting",
          error,
        };
      });
      setUploads((all) => [...items, ...all.filter((u) => u.state !== "error")]);
      const valid = items.filter((i) => i.state === "waiting");
      for (const item of valid) {
        readDuration(item.file).then((duration) => patch(item.key, { duration }));
      }
      const single = valid.length === 1 && !running.current;
      queue.current.push(...valid);
      void drain(single);
    },
    [config, drain, patch],
  );

  const dismiss = (key: string) => {
    queue.current = queue.current.filter((u) => u.key !== key);
    aborters.current.get(key)?.abort();
    setUploads((all) => all.filter((u) => u.key !== key));
  };

  return (
    <div className="mx-auto w-full max-w-3xl py-8 sm:py-12">
      <h1 className="text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
        Turn recordings into text
      </h1>
      <p className="mt-3 max-w-xl text-pretty text-muted-foreground">
        Add an audio or video file. The language is detected for you, and the transcript stays in
        that language.
      </p>

      {offline && (
        <p
          role="alert"
          className="mt-6 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          Can&apos;t reach the transcription server. Start the backend, then reload this page.
        </p>
      )}

      <DropZone config={config} onFiles={addFiles} />

      {uploads.length > 0 && (
        <ul className="mt-4 space-y-2" aria-label="Uploads">
          {uploads.map((item) => (
            <UploadRow key={item.key} item={item} onDismiss={() => dismiss(item.key)} />
          ))}
        </ul>
      )}

      <RecentTranscripts />
    </div>
  );
}

function DropZone({
  config,
  onFiles,
}: {
  config: AppConfig | null;
  onFiles: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const depth = useRef(0);
  const [over, setOver] = useState(false);
  const extensions = config
    ? [...new Set([...config.audio_extensions, ...config.video_extensions])]
    : FALLBACK_EXTENSIONS;

  // Dropping a file beside the target would otherwise navigate away from the page.
  useEffect(() => {
    const prevent = (event: DragEvent) => event.preventDefault();
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
    };
  }, []);

  return (
    <div
      onDragEnter={() => {
        depth.current++;
        setOver(true);
      }}
      onDragLeave={() => {
        if (--depth.current <= 0) setOver(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        depth.current = 0;
        setOver(false);
        onFiles([...event.dataTransfer.files]);
      }}
      className={cn(
        "mt-8 flex flex-col items-center rounded-2xl border border-dashed border-foreground/20 bg-card px-6 py-14 text-center shadow-xs transition-colors",
        over && "border-solid border-brand bg-brand-soft",
      )}
    >
      <Upload
        className={cn(
          "size-6 text-muted-foreground transition-transform",
          over && "-translate-y-1 text-brand",
        )}
        aria-hidden="true"
      />
      <p className="mt-4 font-medium">{over ? "Drop to upload" : "Drag files here"}</p>
      <Button size="lg" className="mt-4 px-4" onClick={() => input.current?.click()}>
        Browse files
      </Button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        data-testid="file-input"
        accept={extensions.map((e) => `.${e}`).join(",")}
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
      <p className="mt-6 text-sm text-muted-foreground">
        {extensions.map((e) => e.toUpperCase()).join(", ")}
      </p>
      {config && (
        <p className="mt-1 text-sm text-muted-foreground">
          Up to {formatBytes(config.max_upload_bytes)} and{" "}
          {config.max_duration_seconds < 7200
            ? `${Math.round(config.max_duration_seconds / 60)} minutes`
            : `${Math.round(config.max_duration_seconds / 360) / 10} hours`}{" "}
          per file
        </p>
      )}
    </div>
  );
}

function UploadRow({ item, onDismiss }: { item: UploadItem; onDismiss: () => void }) {
  const extension = extensionOf(item.file.name);
  const details = [
    extension.toUpperCase(),
    formatBytes(item.file.size),
    item.duration !== null && formatTime(item.duration),
  ].filter(Boolean);
  const percent = Math.round(item.progress * 100);
  const status =
    item.state === "waiting"
      ? "Waiting"
      : percent < 100
        ? `Uploading ${percent}%`
        : "Checking file";
  return (
    <li
      className={cn(
        "animate-in fade-in slide-in-from-top-1 rounded-xl border bg-card px-4 py-3 shadow-xs",
        item.state === "error" && "border-destructive/40 bg-destructive/5",
      )}
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" title={item.file.name}>
            <bdi>{item.file.name}</bdi>
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">{details.join(" · ")}</p>
        </div>
        {item.state !== "error" && (
          <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{status}</span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onDismiss}
          aria-label={item.state === "error" ? "Dismiss" : `Cancel upload of ${item.file.name}`}
        >
          <X />
        </Button>
      </div>
      {item.state === "error" ? (
        <p role="alert" className="mt-2 flex gap-2 text-sm text-pretty text-destructive">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {item.error}
        </p>
      ) : (
        <Progress value={percent} aria-label="Upload progress" className="mt-3" />
      )}
    </li>
  );
}

function RecentTranscripts() {
  const ids = useHistory();
  const [jobs, setJobs] = useState<Record<string, Job>>(knownJobs);
  const [loaded, setLoaded] = useState(() => Object.keys(knownJobs()).length > 0);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let known: Record<string, Job> = {};
    async function refresh() {
      const pending = ids.filter((id) => !known[id] || isActive(known[id]));
      const results = await Promise.all(
        pending.map((id) =>
          api.job(id).catch((error) => {
            if (error instanceof ApiError && error.status === 404) removeFromHistory(id);
            return null;
          }),
        ),
      );
      if (stopped) return;
      known = { ...known };
      for (const job of results) {
        if (!job) continue;
        known[job.id] = job;
        rememberJob(job);
      }
      setJobs(known);
      setLoaded(true);
      if (Object.values(known).some(isActive)) timer = setTimeout(refresh, 2000);
    }
    void refresh();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [ids]);

  const visible = ids.map((id) => jobs[id]).filter(Boolean);
  return (
    <section className="mt-12" aria-labelledby="recent">
      <h2 id="recent" className="text-sm font-medium">
        Recent transcripts
      </h2>
      {!loaded && ids.length > 0 ? (
        <div className="mt-3 space-y-px" aria-hidden="true">
          {ids.slice(0, 3).map((id) => (
            <div key={id} className="h-16 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          Files you transcribe in this browser will be listed here.
        </p>
      ) : (
        <ul className="mt-3 divide-y overflow-hidden rounded-xl border bg-card shadow-xs">
          {visible.map((job) => {
            const Icon = job.media_type === "video" ? FileVideo : FileAudio;
            return (
              <li key={job.id}>
                <Link
                  href={`/t/${job.id}`}
                  prefetch={false}
                  onPointerEnter={() => preloadTranscript(job)}
                  onFocus={() => preloadTranscript(job)}
                  className="flex items-center gap-3 px-4 py-3 transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted"
                >
                  <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      <bdi>{job.filename}</bdi>
                    </span>
                    <span className="mt-0.5 block text-sm text-muted-foreground tabular-nums">
                      {[
                        job.duration && formatTime(job.duration),
                        job.language?.name,
                        new Date(job.created_at * 1000).toLocaleDateString(undefined, {
                          day: "numeric",
                          month: "short",
                        }),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  {job.status !== "completed" && (
                    <span
                      className={cn(
                        "shrink-0 text-sm tabular-nums",
                        job.status === "failed" ? "text-destructive" : "text-brand",
                      )}
                    >
                      {statusLabel(job)}
                      {isActive(job) &&
                        job.status !== "queued" &&
                        ` ${Math.round(job.progress * 100)}%`}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
