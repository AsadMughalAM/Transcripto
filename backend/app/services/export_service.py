"""Turns stored segments into readable paragraphs and downloadable files."""
import json
import textwrap
from typing import Any

from ..languages import language_name

SENTENCE_END = tuple(".?!…。？！۔؟।")
CLOSERS = "\"'”’»)]"
PARAGRAPH_GAP = 2.0
PARAGRAPH_CHARS = 450
# Whisper often leaves out punctuation in some languages, Urdu included. Then break here anyway.
UNPUNCTUATED_GAP = 4.0
UNPUNCTUATED_CHARS = 700

MIME_TYPES = {
    "txt": "text/plain",
    "srt": "application/x-subrip",
    "vtt": "text/vtt",
    "json": "application/json",
}


def paragraphs(segments: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    """Group segments, breaking at long pauses or once a paragraph is long, preferably at a sentence end."""
    groups: list[list[dict[str, Any]]] = []
    length = 0
    for segment in segments:
        if not segment["text"].strip():
            continue
        if groups:
            previous = groups[-1][-1]
            ended = previous["text"].rstrip().rstrip(CLOSERS).endswith(SENTENCE_END)
            pause = segment["start"] - previous["end"]
            max_pause = PARAGRAPH_GAP if ended else UNPUNCTUATED_GAP
            max_chars = PARAGRAPH_CHARS if ended else UNPUNCTUATED_CHARS
            if pause < max_pause and length < max_chars:
                groups[-1].append(segment)
                length += len(segment["text"])
                continue
        groups.append([segment])
        length = len(segment["text"])
    return groups


def timestamp(seconds: float, separator: str) -> str:
    ms = max(0, round(seconds * 1000))
    hours, ms = divmod(ms, 3_600_000)
    minutes, ms = divmod(ms, 60_000)
    secs, ms = divmod(ms, 1000)
    return f"{hours:02}:{minutes:02}:{secs:02}{separator}{ms:03}"


def export(fmt: str, job: dict[str, Any], segments: list[dict[str, Any]]) -> str:
    return {"txt": _txt, "srt": _srt, "vtt": _vtt, "json": _json}[fmt](job, segments)


def _txt(job: dict[str, Any], segments: list[dict[str, Any]]) -> str:
    return "\n\n".join(" ".join(s["text"].strip() for s in p) for p in paragraphs(segments)) + "\n"


def _cues(segments: list[dict[str, Any]], separator: str) -> list[tuple[str, str]]:
    cues = []
    for segment in segments:
        # A blank line would end the cue early, so collapse whitespace before wrapping.
        text = " ".join(segment["text"].split())
        if text:
            end = max(segment["end"], segment["start"] + 0.001)
            times = f"{timestamp(segment['start'], separator)} --> {timestamp(end, separator)}"
            cues.append((times, "\n".join(textwrap.wrap(text, 48))))
    return cues


def _srt(job: dict[str, Any], segments: list[dict[str, Any]]) -> str:
    # "-->" inside text would be read as a timing line.
    return "\n".join(
        f"{i}\n{times}\n{text.replace('-->', '→')}\n"
        for i, (times, text) in enumerate(_cues(segments, ","), 1)
    )


def _vtt(job: dict[str, Any], segments: list[dict[str, Any]]) -> str:
    def escape(text: str) -> str:
        return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    return "WEBVTT\n\n" + "\n".join(f"{t}\n{escape(x)}\n" for t, x in _cues(segments, "."))


def _json(job: dict[str, Any], segments: list[dict[str, Any]]) -> str:
    code = job["language"]
    return json.dumps(
        {
            "file": job["filename"],
            "duration": job["duration"],
            "language": code and {
                "code": code,
                "name": language_name(code),
                "confidence": job["language_confidence"],
            },
            "model": job["model"],
            "text": _txt(job, segments).strip(),
            "segments": [
                {
                    "id": s["id"],
                    "start": round(s["start"], 3),
                    "end": round(s["end"], 3),
                    "text": s["text"],
                    "edited": bool(s["edited"]),
                }
                for s in segments
            ],
        },
        ensure_ascii=False,
        indent=2,
    )
