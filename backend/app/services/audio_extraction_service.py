"""Extracts speech-ready audio (16 kHz mono WAV) and reads it back in small pieces."""
import wave
from collections.abc import Callable
from pathlib import Path

import numpy as np

from ..errors import AppError, MediaError
from .media_service import SAFE_INPUT, run_ffmpeg

SAMPLE_RATE = 16_000


def extract_audio(
    source: Path,
    target: Path,
    max_seconds: float,
    on_progress: Callable[[float], None] | None = None,
) -> float:
    """Write the first audio track to target and return its real duration in seconds."""
    partial = target.with_suffix(".part.wav")
    try:
        # -t bounds disk use when a file's header understates its length.
        run_ffmpeg(
            [*SAFE_INPUT, "-i", str(source), "-map", "0:a:0", "-vn", "-sn", "-dn",
             "-t", str(max_seconds + 1), "-ac", "1", "-ar", str(SAMPLE_RATE),
             "-c:a", "pcm_s16le", "-f", "wav", str(partial)],
            on_progress,
        )  # fmt: skip
        duration = audio_duration(partial)
        if duration < 0.1:
            raise MediaError("No audio could be read from this file. It may be corrupted.")
        if duration > max_seconds:
            raise MediaError(
                f"This file is longer than the {max_seconds / 60:.0f} minute limit.",
                code="too_long",
            )
        partial.replace(target)
        return duration
    except MediaError:
        raise
    except AppError:
        raise MediaError("The audio in this file is corrupted and can't be decoded.") from None
    finally:
        partial.unlink(missing_ok=True)


def audio_duration(path: Path) -> float:
    try:
        with wave.open(str(path), "rb") as wav:
            return wav.getnframes() / wav.getframerate()
    except (wave.Error, EOFError):
        return 0.0


def read_audio(path: Path, start: float, seconds: float) -> np.ndarray:
    """Read one window as float32 so long recordings are never fully in memory."""
    with wave.open(str(path), "rb") as wav:
        wav.setpos(min(int(start * SAMPLE_RATE), wav.getnframes()))
        raw = wav.readframes(int(seconds * SAMPLE_RATE))
    return np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0


def quietest_cut(samples: np.ndarray, search_seconds: float = 30) -> int:
    """Sample index of the quietest half second near the end, to avoid cutting through a word."""
    window = SAMPLE_RATE // 2
    offset = max(0, len(samples) - int(search_seconds * SAMPLE_RATE))
    tail = samples[offset:]
    count = len(tail) // window
    if count < 2:
        return len(samples)
    energy = np.square(tail[: count * window]).reshape(count, window).mean(axis=1)
    return offset + int(energy.argmin()) * window + window // 2
