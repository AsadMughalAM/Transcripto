"""Inspecting media with ffprobe and running FFmpeg safely."""
import json
import shutil
import subprocess
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from ..errors import AppError, MediaError

AUDIO_EXTENSIONS = ("mp3", "wav", "m4a", "aac", "flac", "ogg", "webm")
VIDEO_EXTENSIONS = ("mp4", "mov", "mkv", "avi", "webm")
ALLOWED_EXTENSIONS = frozenset(AUDIO_EXTENSIONS + VIDEO_EXTENSIONS)

# Only these demuxers and local files are allowed. Without this, a playlist renamed to .mp4 could
# make FFmpeg read other local files or fetch URLs.
SAFE_INPUT = [
    "-protocol_whitelist", "file",
    "-format_whitelist", "mp3,wav,mov,mp4,m4a,3gp,3g2,mj2,aac,flac,ogg,matroska,webm,avi",
]  # fmt: skip

_WEB_VIDEO = {"h264", "vp8", "vp9", "av1"}
_WEB_AUDIO = {"aac", "mp3", "opus", "vorbis", "flac"}


@dataclass(frozen=True)
class MediaInfo:
    media_type: str  # "audio" | "video"
    duration: float | None
    browser_playable: bool


def ensure_ffmpeg() -> None:
    missing = [t for t in ("ffmpeg", "ffprobe") if shutil.which(t) is None]
    if missing:
        raise RuntimeError(f"{' and '.join(missing)} not found on PATH. Install FFmpeg first.")


def probe(path: Path) -> MediaInfo:
    cmd = [
        "ffprobe", "-v", "error", *SAFE_INPUT, "-show_entries",
        "format=duration:stream=codec_type,codec_name,duration:stream_disposition=attached_pic",
        "-of", "json", str(path),
    ]  # fmt: skip
    try:
        result = subprocess.run(cmd, capture_output=True, timeout=60, stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        raise MediaError("This file took too long to read. It may be corrupted.") from None
    try:
        data = json.loads(result.stdout or b"{}")
    except ValueError:
        data = {}
    streams = data.get("streams") or []
    if result.returncode != 0 or not streams:
        raise MediaError("This file is corrupted or isn't a supported audio or video file.")

    audio = [s for s in streams if s.get("codec_type") == "audio"]
    # Cover art in audio files shows up as a video stream; ignore it.
    video = [
        s
        for s in streams
        if s.get("codec_type") == "video" and not s.get("disposition", {}).get("attached_pic")
    ]
    if not audio:
        raise MediaError("This video has no audio track to transcribe.", code="no_audio")

    durations = [data.get("format", {}).get("duration"), *(s.get("duration") for s in audio)]
    duration = next((d for d in map(_positive_float, durations) if d), None)
    playable = not video or (
        path.suffix.lower() in {".mp4", ".mov", ".webm"}
        and video[0].get("codec_name") in _WEB_VIDEO
        and audio[0].get("codec_name") in _WEB_AUDIO
    )
    return MediaInfo("video" if video else "audio", duration, playable)


def _positive_float(value: object) -> float | None:
    try:
        number = float(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return None
    return number if 0 < number < float("inf") else None


def run_ffmpeg(args: list[str], on_progress: Callable[[float], None] | None = None) -> None:
    """Run FFmpeg, reporting seconds processed. Raising from on_progress stops FFmpeg."""
    cmd = ["ffmpeg", "-hide_banner", "-nostdin", "-y", "-v", "error",
           "-progress", "pipe:1", "-stats_period", "0.5", *args]  # fmt: skip
    # stderr goes to a file-like sink of bounded use: decode errors on damaged files are expected.
    proc = subprocess.Popen(
        cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, text=True
    )
    try:
        assert proc.stdout
        for line in proc.stdout:
            key, _, value = line.strip().partition("=")
            if on_progress and key == "out_time_us" and value.lstrip("-").isdigit():
                on_progress(max(0, int(value)) / 1_000_000)
        if proc.wait() != 0:
            raise AppError("FFmpeg could not process this file.", code="ffmpeg_failed")
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait()
        if proc.stdout:
            proc.stdout.close()


def create_preview(source: Path, target: Path, deadline: float = float("inf")) -> None:
    """Make a browser-playable copy (for MKV, AVI, HEVC...). The original is left untouched."""

    def check_time(_: float) -> None:
        if time.time() > deadline:
            raise AppError("Making a preview took too long.", code="preview_timeout")

    partial = target.with_suffix(".part.mp4")
    try:
        run_ffmpeg([
            *SAFE_INPUT, "-i", str(source), "-map", "0:V:0", "-map", "0:a:0",
            "-vf", "scale=-2:'min(720,trunc(ih/2)*2)'", "-c:v", "libx264", "-preset", "ultrafast",
            "-crf", "27", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-ac", "2",
            "-movflags", "+faststart", str(partial),
        ], check_time)  # fmt: skip
        partial.replace(target)
    finally:
        partial.unlink(missing_ok=True)
