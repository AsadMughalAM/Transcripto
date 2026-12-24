import { Maximize, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from "lucide-react";
import { type RefObject, useState } from "react";
import { togglePlay } from "@/components/media-stage";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/format";

const SPEEDS = [1, 1.25, 1.5, 2, 0.75];
const SKIP_SECONDS = 5;

export function PlayerControls({
  mediaRef,
  time,
  duration,
  playing,
  video,
  onTime,
}: {
  mediaRef: RefObject<HTMLVideoElement | null>;
  time: number;
  duration: number;
  playing: boolean;
  video: boolean;
  onTime: (seconds: number) => void;
}) {
  const [speed, setSpeed] = useState(1);
  const [muted, setMuted] = useState(false);

  const seek = (seconds: number) => {
    const next = Math.min(Math.max(0, seconds), duration);
    if (mediaRef.current) mediaRef.current.currentTime = next;
    onTime(next);
  };
  const changeSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    if (mediaRef.current) mediaRef.current.playbackRate = next;
    setSpeed(next);
  };
  const toggleMute = () => {
    if (mediaRef.current) mediaRef.current.muted = !muted;
    setMuted(!muted);
  };

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 md:flex-nowrap">
      <div className="flex basis-full items-center gap-3 text-xs text-muted-foreground tabular-nums md:order-2 md:flex-1 md:basis-auto">
        <span className="min-w-8">{formatTime(time)}</span>
        <input
          type="range"
          min={0}
          max={duration}
          step={0.1}
          value={Math.min(time, duration)}
          onChange={(event) => seek(Number(event.target.value))}
          aria-label="Position"
          aria-valuetext={`${formatTime(time)} of ${formatTime(duration)}`}
          className="block h-6 min-w-0 flex-1 cursor-pointer accent-brand outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        />
        <span className="min-w-8 text-right">{formatTime(duration)}</span>
      </div>
      <div className="flex items-center gap-1 md:order-1">
        <Button
          variant="ghost"
          size="icon-lg"
          onClick={() => seek(time - SKIP_SECONDS)}
          aria-label={`Back ${SKIP_SECONDS} seconds`}
        >
          <RotateCcw />
        </Button>
        <Button
          onClick={() => togglePlay(mediaRef.current)}
          aria-label={playing ? "Pause" : "Play"}
          className="size-10 rounded-full [&_svg]:fill-current"
        >
          {playing ? <Pause /> : <Play className="translate-x-px" />}
        </Button>
        <Button
          variant="ghost"
          size="icon-lg"
          onClick={() => seek(time + SKIP_SECONDS)}
          aria-label={`Forward ${SKIP_SECONDS} seconds`}
        >
          <RotateCw />
        </Button>
      </div>
      <div className="ml-auto flex items-center md:order-3 md:ml-0">
        <Button
          variant="ghost"
          onClick={changeSpeed}
          aria-label={`Playback speed ${speed}`}
          className="min-w-14 tabular-nums"
        >
          {speed}x
        </Button>
        <Button
          variant="ghost"
          size="icon-lg"
          onClick={toggleMute}
          aria-label={muted ? "Unmute" : "Mute"}
        >
          {muted ? <VolumeX /> : <Volume2 />}
        </Button>
        {video && (
          <Button
            variant="ghost"
            size="icon-lg"
            onClick={() => void mediaRef.current?.requestFullscreen?.().catch(() => {})}
            aria-label="Full screen"
          >
            <Maximize />
          </Button>
        )}
      </div>
    </div>
  );
}
