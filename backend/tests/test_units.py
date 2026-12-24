import httpx
import numpy as np
import pytest

from app.config import Settings
from app.errors import AppError
from app.languages import LANGUAGES
from app.services import export_service
from app.services import language_detection_service as detection
from app.services.audio_extraction_service import SAMPLE_RATE, quietest_cut
from app.services.language_detection_service import combine
from app.services.transcription_service import OpenAIEngine


def segment(i, start, end, text):
    return {"id": i, "start": start, "end": end, "text": text, "edited": 0}


def test_languages_cover_whisper():
    from faster_whisper.tokenizer import _LANGUAGE_CODES

    assert set(LANGUAGES) == set(_LANGUAGE_CODES)


def test_detection_combines_windows():
    result = combine([{"ur": 0.5, "hi": 0.45}, {"ur": 0.4, "hi": 0.55}, {"ur": 0.8, "hi": 0.2}])
    assert result.code == "ur" and not result.multilingual
    assert combine([{"ur": 0.9}, {"hi": 0.9}]).multilingual is False
    assert combine([{"ur": 0.9}, {"en": 0.9}]).multilingual is True
    assert combine([]).code is None


def test_uncertain_language_is_settled_by_trial(monkeypatch):
    monkeypatch.setattr(detection, "read_audio", lambda *_: np.zeros(16000, dtype=np.float32))

    class Engine:
        measures_confidence = True

        def __init__(self, windows, scores):
            self.windows, self.scores, self.tried = list(windows), scores, []

        def detect_language(self, samples):
            return self.windows.pop(0)

        def score(self, samples, language):
            self.tried.append(language)
            return self.scores[language]

    # Taken from a real voice note: Urdu with English words, first labelled English.
    mixed = [{"en": 0.8, "hi": 0.1, "ur": 0.05}, {"en": 0.47, "hi": 0.3, "ur": 0.16}]
    engine = Engine(mixed, {"en": -1.14, "ur": -1.43, "hi": -0.3})
    assert detection.detect_language(engine, None, 62).code == "ur"

    clear = Engine([{"en": 0.99}], {})
    assert detection.detect_language(clear, None, 20).code == "en" and clear.tried == []
    assert detection.pick({"en": -0.2, "ur": -1.0}, ["ur"]) == "en"
    assert detection.pick({"en": -1.0, "ur": -0.2}, ["hi"]) == "hi"


def test_paragraphs_break_on_pause_and_length():
    items = [segment(0, 0, 1, "One."), segment(1, 1.1, 2, "Two."), segment(2, 6, 7, "Three.")]
    assert [[s["id"] for s in p] for p in export_service.paragraphs(items)] == [[0, 1], [2]]
    long = [segment(i, i, i + 1, "x" * 200 + "۔") for i in range(6)]
    assert [len(p) for p in export_service.paragraphs(long)] == [3, 3]
    unpunctuated = [segment(i, i, i + 1, "x" * 200) for i in range(6)]
    assert [len(p) for p in export_service.paragraphs(unpunctuated)] == [4, 2]


def test_timestamp_rounds_and_carries():
    assert export_service.timestamp(3661.9996, ",") == "01:01:02,000"


def test_cut_lands_in_the_quiet_part():
    samples = np.random.default_rng(0).normal(0, 0.3, 60 * SAMPLE_RATE).astype(np.float32)
    samples[45 * SAMPLE_RATE : 46 * SAMPLE_RATE] = 0
    assert 45 <= quietest_cut(samples) / SAMPLE_RATE <= 46


@pytest.fixture
def hosted(monkeypatch):
    """The hosted engine with canned replies, and the requests it sent."""
    monkeypatch.setattr("app.services.transcription_service.time.sleep", lambda _: None)

    def build(*replies):
        engine = OpenAIEngine(
            Settings(openai_api_key="test", openai_base_url="https://host/v1/", openai_model="m")
        )
        seen, queue = [], list(replies)

        def handler(request):
            assert request.url == "https://host/v1/audio/transcriptions"
            seen.append(request.read())
            return queue.pop(0)

        engine._client = httpx.Client(transport=httpx.MockTransport(handler))
        return engine, seen

    return build


def reply(language, logprob=-0.2, silence=0.0):
    part = {
        "start": 0,
        "end": 1.5,
        "text": " سلام",
        "avg_logprob": logprob,
        "no_speech_prob": silence,
    }
    return httpx.Response(200, json={"language": language, "segments": [part]})


SECOND = np.zeros(SAMPLE_RATE, dtype=np.float32)


def test_hosted_engine_parses_response_and_reports_errors(hosted):
    engine, seen = hosted(reply("urdu"), httpx.Response(500, text="internal"))
    assert [(s.end, s.language) for s in engine.transcribe(SECOND, "ur", False)] == [(1.5, "ur")]
    assert engine.name == "m" and b'name="language"' in seen[0] and b"fLaC" in seen[0]
    with pytest.raises(AppError, match="500"):
        list(engine.transcribe(SECOND, None, False))


def test_hosted_engine_waits_out_rate_limits_and_drops_invented_text(hosted):
    limited = httpx.Response(429, headers={"retry-after": "2"})
    engine, seen = hosted(limited, reply("en", logprob=-1.5, silence=0.9))
    assert list(engine.transcribe(SECOND, "en", False)) == [] and len(seen) == 2
    engine, seen = hosted(httpx.Response(429, headers={"retry-after": "3000"}))
    with pytest.raises(AppError, match="usage limit"):
        list(engine.transcribe(SECOND, "en", False))


def test_hosted_detection_tries_the_preferred_language(hosted, monkeypatch):
    monkeypatch.setattr(detection, "read_audio", lambda *_: SECOND)
    engine, seen = hosted(reply("english"), reply("english", -1.1), reply("urdu", -0.3))
    result = detection.detect_language(engine, None, 20)
    assert (result.code, result.confidence, result.candidates) == ("ur", None, [])
    engine, seen = hosted(reply("hindi"))
    assert detection.detect_language(engine, None, 20).code == "ur" and len(seen) == 1
