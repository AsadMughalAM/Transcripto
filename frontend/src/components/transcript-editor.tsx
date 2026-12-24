import { Check, ChevronDown, Copy, Download, Pencil } from "lucide-react";
import { memo, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { SaveState } from "@/hooks/use-autosave";
import { api } from "@/lib/api";
import { formatTime } from "@/lib/format";
import type { ExportFormat, Job, Segment, Transcript } from "@/lib/types";
import { cn } from "@/lib/utils";

const FORMATS: { format: ExportFormat; label: string; hint: string }[] = [
  { format: "txt", label: "TXT", hint: "Plain text" },
  { format: "srt", label: "SRT", hint: "Subtitles" },
  { format: "vtt", label: "VTT", hint: "Web subtitles" },
  { format: "json", label: "JSON", hint: "Text with timestamps" },
];

type View = "segments" | "text" | "video";
const VIEW_LABEL: Record<View, string> = { segments: "Timestamps", text: "Text", video: "Video" };

const SAVE_LABEL: Record<SaveState, string> = {
  idle: "",
  saving: "Saving",
  saved: "Saved",
  error: "Not saved. Check your connection.",
};

export function TranscriptEditor({
  job,
  transcript,
  video,
  time,
  onSeek,
  onEdit,
  saveState,
  flush,
}: {
  job: Job;
  transcript: Transcript;
  video?: ReactNode;
  time: number;
  onSeek?: (seconds: number) => void;
  onEdit: (id: number, text: string) => void;
  saveState: SaveState;
  flush: () => Promise<void>;
}) {
  const [view, setView] = useState<View>("segments");
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const { segments, paragraphs } = transcript;
  const views: View[] = video ? ["segments", "text", "video"] : ["segments", "text"];
  const language = job.language?.code;

  // Rows are memoised, so they need callbacks that never change.
  const handlers = useRef({ onSeek, onEdit });
  useEffect(() => {
    handlers.current = { onSeek, onEdit };
  });
  const seek = useCallback((seconds: number) => handlers.current.onSeek?.(seconds), []);
  const edit = useCallback((id: number, text: string) => handlers.current.onEdit(id, text), []);

  const textOf = new Map(segments.map((s) => [s.id, s.text.trim()]));
  const paragraphText = paragraphs
    .map((ids) =>
      ids
        .map((id) => textOf.get(id))
        .filter(Boolean)
        .join(" "),
    )
    .filter(Boolean);
  const active = time > 0 ? activeSegment(segments, time) : -1;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(paragraphText.join("\n\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Your browser blocked copying. Select the text and copy it instead.");
    }
  };

  const download = async (format: ExportFormat) => {
    try {
      await flush(); // so the file includes edits made a moment ago
      const link = document.createElement("a");
      link.href = api.exportUrl(job.id, format);
      link.download = "";
      link.click();
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  return (
    <section
      aria-label="Transcript"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-card shadow-xs"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3">
        <div className="flex rounded-lg bg-muted p-0.5" role="group" aria-label="View">
          {views.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              onClick={() => {
                setView(value);
                if (value !== "segments") setEditing(false);
              }}
              className={cn(
                "h-7 rounded-md px-3 text-sm font-medium text-muted-foreground transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                view === value && "bg-card text-foreground shadow-xs dark:bg-foreground/15",
              )}
            >
              {VIEW_LABEL[value]}
            </button>
          ))}
        </div>
        <span
          role="status"
          className={cn(
            "text-sm text-muted-foreground",
            saveState === "error" && "text-destructive",
          )}
        >
          {SAVE_LABEL[saveState]}
        </span>
        {segments.length > 0 && (
          <div className="flex w-full gap-1.5 *:min-w-0 *:flex-auto *:px-2 sm:gap-2 sm:*:px-2.5 sm:ml-auto sm:w-auto sm:*:flex-none">
            <Button
              variant={editing ? "default" : "outline"}
              aria-pressed={editing}
              onClick={() => {
                setView("segments");
                setEditing(!editing);
              }}
            >
              {editing ? <Check /> : <Pencil />} {editing ? "Done" : "Edit"}
            </Button>
            <Button variant="outline" onClick={copy}>
              {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" />}>
                <Download /> Download <ChevronDown />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {FORMATS.map(({ format, label, hint }) => (
                  <DropdownMenuItem key={format} onClick={() => download(format)} className="py-1.5">
                    <span className="w-12 font-medium">{label}</span>
                    <span className="text-muted-foreground">{hint}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      <div className="relative min-h-0 flex-1">
        {view !== "video" && (
          <div
            data-scroller
            tabIndex={0}
            role="region"
            aria-label="Transcript text"
            className="h-full overflow-y-auto overscroll-contain outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
          >
            {!segments.length ? (
              <div className="px-6 py-12 text-center">
                <h2 className="font-medium">No speech found</h2>
                <p className="mx-auto mt-2 max-w-sm text-sm text-pretty text-muted-foreground">
                  Nothing in this file sounded like speech. Check that you picked the right recording.
                </p>
              </div>
            ) : view === "text" ? (
              <div className="space-y-5 p-5 sm:p-6">
                {paragraphText.map((text, index) => (
                  <p key={index} dir="auto" lang={language} className="transcript-text">
                    {text}
                  </p>
                ))}
              </div>
            ) : (
              <ol className="p-2">
                {segments.map((segment, index) => (
                  <SegmentRow
                    key={segment.id}
                    segment={segment}
                    language={language}
                    active={index === active}
                    editing={editing}
                    seekable={!!onSeek}
                    onSeek={seek}
                    onEdit={edit}
                  />
                ))}
              </ol>
            )}
          </div>
        )}
        {video && (
          // Stays mounted, so it keeps playing on the other tabs and can still go full screen.
          <div
            className={cn(
              "absolute inset-0",
              view !== "video" && "pointer-events-none invisible [&_video:fullscreen]:visible",
            )}
          >
            {video}
          </div>
        )}
      </div>
    </section>
  );
}

/** Index of the segment being spoken: the last one that has started. */
function activeSegment(segments: Segment[], time: number): number {
  let low = 0;
  let high = segments.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (segments[middle].start <= time + 0.05) low = middle + 1;
    else high = middle - 1;
  }
  return high;
}

const SegmentRow = memo(function SegmentRow({
  segment,
  language,
  active,
  editing,
  seekable,
  onSeek,
  onEdit,
}: {
  segment: Segment;
  language?: string;
  active: boolean;
  editing: boolean;
  seekable: boolean;
  onSeek: (seconds: number) => void;
  onEdit: (id: number, text: string) => void;
}) {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // Don't pull the page around while someone is typing.
    if (!active || editing) return;
    // Scroll only the transcript box; scrollIntoView would also move the page on phones.
    const box = row.current?.closest("[data-scroller]");
    if (!row.current || !box) return;
    const rowRect = row.current.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    if (rowRect.top < boxRect.top || rowRect.bottom > boxRect.bottom) {
      box.scrollBy({ top: rowRect.top - boxRect.top - boxRect.height / 3, behavior: "smooth" });
    }
  }, [active, editing]);

  const time = formatTime(segment.start);
  return (
    <li
      ref={row}
      aria-current={active || undefined}
      className={cn(
        "segment-row flex items-start gap-3 rounded-lg px-3 py-2 transition-colors",
        active && "bg-brand-soft",
      )}
    >
      {seekable ? (
        <button
          type="button"
          onClick={() => onSeek(segment.start)}
          aria-label={`Play from ${time}`}
          className="mt-0.5 min-w-14 shrink-0 rounded-md px-1.5 py-0.5 text-left font-mono text-xs leading-5 text-brand tabular-nums outline-none hover:bg-brand/10 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {time}
        </button>
      ) : (
        <span className="mt-0.5 min-w-14 shrink-0 px-1.5 py-0.5 font-mono text-xs leading-5 text-muted-foreground tabular-nums">
          {time}
        </span>
      )}
      {editing ? (
        <textarea
          value={segment.text}
          onChange={(event) => onEdit(segment.id, event.target.value)}
          dir="auto"
          lang={language}
          rows={1}
          maxLength={10000}
          aria-label={`Text at ${time}`}
          className="transcript-text field-sizing-content min-w-0 flex-1 resize-none rounded-md border bg-background px-2 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        />
      ) : (
        <p
          dir="auto"
          lang={language}
          className="transcript-text min-w-0 flex-1 [overflow-wrap:anywhere]"
        >
          {segment.text}
        </p>
      )}
    </li>
  );
});
