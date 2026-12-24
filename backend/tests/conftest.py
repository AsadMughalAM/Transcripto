import os
import subprocess
import tempfile
from pathlib import Path

# Must be set before the app reads its settings.
os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="transcripto-test-")
os.environ["EMBEDDED_WORKER"] = "false"
os.environ["MAX_UPLOAD_MB"] = "2"
os.environ["MAX_DURATION_MINUTES"] = "1"
os.environ["RETRY_BACKOFF_SECONDS"] = "0"
os.environ["TRANSCRIPTION_PROVIDER"] = "faster-whisper"
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", "")  # also try Postgres

import pytest
from fastapi.testclient import TestClient

from app import worker as worker_module
from app.main import app
from app.services import storage
from app.services.transcription_service import SpeechSegment


def ffmpeg(*args: str) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", *args], check=True)


@pytest.fixture(scope="session")
def media(tmp_path_factory) -> Path:
    folder = tmp_path_factory.mktemp("media")
    tone = ["-f", "lavfi", "-i", "sine=frequency=300:duration=3"]
    video = ["-f", "lavfi", "-i", "testsrc=size=160x120:rate=10:duration=3"]
    ffmpeg(*tone, str(folder / "tone.wav"))
    ffmpeg(*video, *tone, "-c:v", "libx264", "-pix_fmt", "yuv420p", str(folder / "clip.mp4"))
    ffmpeg(*video, *tone, "-c:v", "mpeg4", "-c:a", "mp3", str(folder / "clip.avi"))
    ffmpeg(*video, "-c:v", "libx264", "-pix_fmt", "yuv420p", str(folder / "mute.mp4"))
    ffmpeg("-f", "lavfi", "-i", "sine=duration=70", "-b:a", "32k", str(folder / "long.mp3"))
    return folder


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client
        jobs = test_client.app.state.jobs
        for job_id in jobs.db.job_ids():
            storage.remove_job_dir(job_id)
            jobs.db.delete_job(job_id)


class FakeEngine:
    """Stands in for Whisper so job logic can be tested quickly and exactly."""

    name = "fake"
    measures_confidence = True

    def __init__(self, failures: int = 0, on_segment=None):
        self.failures = failures
        self.on_segment = on_segment
        self.calls: list[tuple] = []

    def detect_language(self, samples):
        return {"ur": 0.9, "hi": 0.1}

    def transcribe(self, samples, language, multilingual):
        self.calls.append((len(samples), language, multilingual))
        if self.failures:
            self.failures -= 1
            raise RuntimeError("secret internal detail")
        yield SpeechSegment(0.0, 1.0, " پہلا جملہ۔")
        if self.on_segment:
            self.on_segment()
        yield SpeechSegment(1.0, 2.0, " دوسرا & <b>جملہ</b>۔")


@pytest.fixture
def run_worker(monkeypatch):
    def run(engine: FakeEngine) -> None:
        monkeypatch.setattr(worker_module, "get_engine", lambda: engine)
        worker = worker_module.Worker()
        while job_id := worker.db.claim_job(worker.id, 3):
            worker.process(job_id)
        for job_id in worker.db.pending_previews():
            worker._build_preview(job_id)

    return run


@pytest.fixture
def upload(client, media):
    def send(name: str, filename: str | None = None):
        return client.post(
            "/api/jobs",
            params={"filename": filename or name},
            content=(media / name).read_bytes(),
        )

    return send
