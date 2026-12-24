"""Speech-to-text engines behind one small interface.

Both engines always run the "transcribe" task, never "translate", so output stays in the
language that was spoken.
"""

import logging
import os
import subprocess
import tempfile
import time
from collections.abc import Iterator
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Protocol

import numpy as np

from ..config import Settings, get_settings
from ..errors import AppError
from ..languages import language_code
from .audio_extraction_service import SAMPLE_RATE

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class SpeechSegment:
    start: float
    end: float
    text: str
    language: str | None = None


class TranscriptionEngine(Protocol):
    name: str
    measures_confidence: bool  # whether detect_language returns real probabilities

    def detect_language(self, samples: np.ndarray) -> dict[str, float]:
        """Language probabilities; empty when there is no speech."""

    def score(self, samples: np.ndarray, language: str) -> float:
        """How well the speech fits a language: average log probability, higher is better."""

    def transcribe(
        self, samples: np.ndarray, language: str | None, multilingual: bool
    ) -> Iterator[SpeechSegment]:
        """Yield segments as they are recognised, with times relative to samples."""


class FasterWhisperEngine:
    measures_confidence = True

    def __init__(self, settings: Settings):
        from faster_whisper import WhisperModel

        self.name = settings.whisper_model
        self._beam_size = settings.whisper_beam_size
        device, compute_type = settings.whisper_device, settings.whisper_compute_type
        if device == "auto":
            import ctranslate2

            device = "cuda" if ctranslate2.get_cuda_device_count() > 0 else "cpu"
        if compute_type == "default":
            compute_type = "float16" if device == "cuda" else "int8"
        log.info("Loading %s on %s (%s)", self.name, device, compute_type)
        self._model = WhisperModel(
            self.name,
            device=device,
            compute_type=compute_type,
            cpu_threads=settings.whisper_cpu_threads,
        )

    def detect_language(self, samples: np.ndarray) -> dict[str, float]:
        from faster_whisper.vad import collect_chunks, get_speech_timestamps

        speech = get_speech_timestamps(samples)
        if not speech:
            return {}
        chunks, _ = collect_chunks(samples, speech)
        _, _, probabilities = self._model.detect_language(np.concatenate(chunks))
        return dict(probabilities)

    def score(self, samples: np.ndarray, language: str) -> float:
        segments, _ = self._model.transcribe(
            samples, language=language, beam_size=1, temperature=0, vad_filter=True,
            condition_on_previous_text=False,
        )  # fmt: skip
        parts = [(s.avg_logprob, len(s.tokens)) for s in segments]
        tokens = sum(count for _, count in parts)
        return sum(p * count for p, count in parts) / tokens if tokens else float("-inf")

    def transcribe(
        self, samples: np.ndarray, language: str | None, multilingual: bool
    ) -> Iterator[SpeechSegment]:
        segments, _ = self._model.transcribe(
            samples,
            task="transcribe",
            language=language,
            multilingual=multilingual,
            beam_size=self._beam_size,
            vad_filter=True,  # skips silence, where Whisper tends to invent text
            condition_on_previous_text=False,  # stops one mistake turning into a repeat loop
        )
        for segment in segments:
            yield SpeechSegment(segment.start, segment.end, segment.text)


class OpenAIEngine:
    """OpenAI, or any service with the same API. Audio leaves the server when this is enabled."""

    measures_confidence = False
    _MAX_WAIT_SECONDS = 60
    _MAX_WAITS = 5

    def __init__(self, settings: Settings):
        import httpx

        if not settings.openai_api_key:
            raise AppError("The OpenAI provider is selected but OPENAI_API_KEY is not set.")
        self.name = settings.openai_model
        self._preferred = settings.preferred_language_list
        self._url = settings.openai_base_url.rstrip("/") + "/audio/transcriptions"
        self._client = httpx.Client(
            headers={"Authorization": f"Bearer {settings.openai_api_key}"}, timeout=600
        )

    def detect_language(self, samples: np.ndarray) -> dict[str, float]:
        """The API names one language without saying how sure it is, and labels Urdu that mixes in
        English words as English. The preferred languages are kept as rivals, to be tried."""
        body = self._request(samples, None)
        spoken = language_code(body.get("language") or "")
        if not spoken or not body["segments"]:
            return {}
        codes = list(dict.fromkeys([spoken, *self._preferred]))
        return {code: 1 / len(codes) for code in codes}

    def score(self, samples: np.ndarray, language: str) -> float:
        parts = [
            (s["avg_logprob"], s["end"] - s["start"])
            for s in self._request(samples, language)["segments"]
        ]
        seconds = sum(length for _, length in parts)
        return sum(p * length for p, length in parts) / seconds if seconds else float("-inf")

    def transcribe(
        self, samples: np.ndarray, language: str | None, multilingual: bool
    ) -> Iterator[SpeechSegment]:
        body = self._request(samples, None if multilingual else language)
        spoken = language_code(body.get("language") or "")
        for item in body["segments"]:
            yield SpeechSegment(item["start"], item["end"], item["text"], spoken)

    def _request(self, samples: np.ndarray, language: str | None) -> dict:
        data = {"model": self.name, "response_format": "verbose_json", "temperature": "0"}
        if language:
            data["language"] = language
        audio = _flac(samples)
        for waits_left in reversed(range(self._MAX_WAITS + 1)):
            response = self._client.post(
                self._url, data=data, files={"file": ("audio.flac", audio, "audio/flac")}
            )
            wait = _retry_after(response) if response.status_code == 429 else None
            if wait is None or wait > self._MAX_WAIT_SECONDS or not waits_left:
                break
            log.info("Rate limited; waiting %.0f s", wait)
            time.sleep(wait)
        if response.status_code == 429:
            raise AppError(
                "The transcription service has reached its usage limit. Try again later."
            )
        if response.status_code >= 400:
            log.error("Transcription API %s: %s", response.status_code, response.text[:500])
            raise AppError(f"The transcription service returned error {response.status_code}.")
        body = response.json()
        # Whisper's own test for text it invented over silence.
        body["segments"] = [
            s for s in body.get("segments") or []
            if s.get("no_speech_prob", 0) < 0.6 or s.get("avg_logprob", 0) > -1
        ]  # fmt: skip
        return body


def _retry_after(response) -> float:
    try:
        return max(1.0, float(response.headers["retry-after"]))
    except (KeyError, ValueError):
        return 10.0


def _flac(samples: np.ndarray) -> bytes:
    """Lossless, and about half the size of WAV, which matters on a slow uplink."""
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "audio.flac"  # a real file, so FFmpeg can write the length
        subprocess.run(
            ["ffmpeg", "-v", "error", "-f", "s16le", "-ar", str(SAMPLE_RATE), "-ac", "1",
             "-i", "pipe:0", str(path)],
            input=pcm, check=True,
        )  # fmt: skip
        return path.read_bytes()


@lru_cache(maxsize=1)
def get_engine() -> TranscriptionEngine:
    """Load the engine once per worker process; models are large."""
    os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
    settings = get_settings()
    if settings.transcription_provider == "openai":
        return OpenAIEngine(settings)
    return FasterWhisperEngine(settings)
