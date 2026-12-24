"""Decides which language a recording is in by sampling several places, not just the intro."""
import logging
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

from ..config import get_settings
from .audio_extraction_service import read_audio
from .transcription_service import TranscriptionEngine

log = logging.getLogger("transcripto.language")

WINDOW_SECONDS = 30
# Each window costs a full encoder pass (over 10 s for a large model on a laptop CPU).
MAX_WINDOWS = 5
MAX_WINDOWS_SHORT = 3
# Hosted services count requests and seconds, and a trial follows anyway.
MAX_WINDOWS_HOSTED = 1
SHORT_SECONDS = 600
MIN_SHARE = 0.05
# Speech that mixes in English words is often labelled English, and Whisper then writes "foreign"
# or translates. Below this confidence, candidates are compared by actually transcribing a sample.
TRIAL_BELOW = 0.9
TRIAL_MIN_SHARE = 0.1
TRIAL_SECONDS = 15
MAX_TRIALS = 3
CONFIDENT = 0.9
# Hindi and Urdu sound nearly the same, so a mix of the two is detector noise, not two languages.
_SAME_SPEECH = {"hi": "ur", "nn": "no", "bs": "hr", "sr": "hr"}


@dataclass
class DetectedLanguage:
    code: str | None
    confidence: float | None = None
    candidates: list[dict] = field(default_factory=list)
    multilingual: bool = False


def detect_language(engine: TranscriptionEngine, audio: Path, duration: float) -> DetectedLanguage:
    detected = _detect(engine, audio, duration)
    if not engine.measures_confidence:
        detected.confidence, detected.candidates = None, []
    return detected


def _detect(engine: TranscriptionEngine, audio: Path, duration: float) -> DetectedLanguage:
    limit = MAX_WINDOWS_SHORT if duration < SHORT_SECONDS else MAX_WINDOWS
    if not engine.measures_confidence:
        limit = MAX_WINDOWS_HOSTED
    count = max(1, min(limit, int(duration // WINDOW_SECONDS)))
    step = duration / count
    windows: list[dict[str, float]] = []
    starts: list[float] = []
    for i in range(count):
        # Centre each window in its slice, so titles and end credits weigh less.
        start = max(0.0, i * step + (step - WINDOW_SECONDS) / 2)
        probabilities = engine.detect_language(read_audio(audio, start, WINDOW_SECONDS))
        if probabilities:
            windows.append(probabilities)
            starts.append(start)
    detected = combine(windows)
    if detected.code is None or detected.multilingual or detected.confidence >= TRIAL_BELOW:
        return detected
    # Sound-alikes would score the same speech twice, so only the likelier one of each is tried.
    shares: dict[str, float] = defaultdict(float)
    likeliest: dict[str, str] = {}
    for candidate in detected.candidates:
        group = _SAME_SPEECH.get(candidate["code"], candidate["code"])
        shares[group] += candidate["confidence"]
        likeliest.setdefault(group, candidate["code"])
    options = [likeliest[group] for group, share in shares.items() if share >= TRIAL_MIN_SHARE]
    if len(options) < 2:
        detected.code = pick({detected.code: 0.0}, get_settings().preferred_language_list)
        return detected
    # Compare on the sample that fits the leading guess worst: that is where a wrong guess shows.
    doubtful = min(range(len(windows)), key=lambda i: windows[i].get(detected.code, 0.0))
    sample = read_audio(audio, starts[doubtful], TRIAL_SECONDS)
    scores = {code: engine.score(sample, code) for code in options[:MAX_TRIALS]}
    log.info("Language trial: %s", {code: round(s, 3) for code, s in scores.items()})
    detected.code = pick(scores, get_settings().preferred_language_list)
    detected.confidence = None  # Chosen by comparison, so no single probability describes it.
    return detected


def pick(scores: dict[str, float], preferred: list[str]) -> str:
    """Best-scoring language. If it has a sound-alike, preference decides which script is used:
    a trial can tell Urdu from English, but not reliably Urdu from Hindi."""
    best = max(scores, key=scores.__getitem__)
    group = _SAME_SPEECH.get(best, best)
    return next((code for code in preferred if _SAME_SPEECH.get(code, code) == group), best)


def combine(windows: list[dict[str, float]]) -> DetectedLanguage:
    if not windows:
        return DetectedLanguage(None)
    totals: dict[str, float] = defaultdict(float)
    for window in windows:
        for code, probability in window.items():
            totals[code] += probability / len(windows)
    ranked = sorted(totals.items(), key=lambda item: item[1], reverse=True)
    confident = {
        _SAME_SPEECH.get(code, code)
        for code, probability in (max(w.items(), key=lambda i: i[1]) for w in windows)
        if probability >= CONFIDENT
    }
    return DetectedLanguage(
        code=ranked[0][0],
        confidence=round(ranked[0][1], 4),
        candidates=[
            {"code": c, "confidence": round(p, 4)} for c, p in ranked[:4] if p >= MIN_SHARE
        ],
        multilingual=len(confident) > 1,
    )
