import { type RefObject, useState } from "react";
import { api } from "@/lib/api";
import type { Job } from "@/lib/types";
import { cn } from "@/lib/utils";

export function togglePlay(media: HTMLVideoElement | null) {
  if (!media) return;
  if (media.paused) void media.play().catch(() => {});
  else media.pause();
}

/** Why there is nothing to play, or null when the media is ready. */
export function previewNote(job: Job): string | null {
  if (!job.media_available)
    return "The media file has been cleaned up. Your transcript is still here.";
  if (job.preview_status === "pending")
    return `Preparing a preview. Browsers can't play ${job.format.toUpperCase()} files directly.`;
  if (job.preview_status === "unavailable")
    return "This file can't be previewed. The transcript isn't affected.";
  return null;
}

/** The media element. Video shows the picture; audio stays hidden. PlayerControls drives both. */
export function MediaStage({
  job,
  mediaRef,
  onTime,
  onPlaying,
}: {
  job: Job;
  mediaRef: RefObject<HTMLVideoElement | null>;
  onTime: (seconds: number) => void;
  onPlaying: (playing: boolean) => void;
}) {
  const [failed, setFailed] = useState(false);
  const video = job.media_type === "video";
  const note =
    previewNote(job) ??
    (failed ? "This file can't be played here. The transcript isn't affected." : null);
  const playable = job.media_available && job.preview_status === "ready" && !failed;

  return (
    <div
      className={cn(
        video && "size-full bg-black",
        !video && !note && "hidden",
      )}
    >
      {note && (
        <p
          className={cn(
            "text-sm text-pretty",
            video
              ? "grid h-full place-items-center p-6 text-center text-white/75"
              : "text-muted-foreground",
          )}
        >
          {note}
        </p>
      )}
      {playable && (
        <video
          ref={mediaRef}
          src={api.mediaUrl(job.id)}
          playsInline
          preload="metadata"
          aria-label={job.filename}
          onClick={(event) => togglePlay(event.currentTarget)}
          onPlay={() => onPlaying(true)}
          onPause={() => onPlaying(false)}
          onError={() => setFailed(true)}
          onTimeUpdate={(event) => onTime(event.currentTarget.currentTime)}
          onSeeked={(event) => onTime(event.currentTarget.currentTime)}
          className={video ? "size-full cursor-pointer object-contain" : "hidden"}
        />
      )}
    </div>
  );
}
