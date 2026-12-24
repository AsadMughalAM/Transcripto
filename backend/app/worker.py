"""Transcription worker. Runs in its own process so the API never blocks on a model.

Start with `python -m app.worker`, or let the API start one (EMBEDDED_WORKER=true).
"""

import logging
import os
import sys
import threading
import time
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from typing import Any

from .config import get_settings
from .db import Database
from .errors import AppError, JobCancelled, MediaError
from .schemas import JobStatus
from .services import storage
from .services.audio_extraction_service import (
    audio_duration,
    extract_audio,
    quietest_cut,
    read_audio,
)
from .services.job_service import JobService
from .services.language_detection_service import detect_language
from .services.media_service import create_preview, ensure_ffmpeg
from .services.transcription_service import get_engine

log = logging.getLogger("transcripto.worker")
POLL_SECONDS = 1.0
HEARTBEAT_SECONDS = 5.0

# Share of the progress bar given to each stage.
EXTRACT_END, DETECT_END, TRANSCRIBE_END = 0.08, 0.12, 0.98


class Worker:
    def __init__(self, db: Database | None = None) -> None:
        self.settings = get_settings()
        self.db = db or Database(self.settings.db_path, self.settings.database_url)
        self.jobs = JobService(self.db)
        self.id = uuid.uuid4().hex

    def run_forever(self) -> None:
        log.info("Worker %s started", self.id[:8])
        threading.Thread(target=self._preview_loop, daemon=True).start()
        while True:
            try:
                self.db.requeue_stale(self.settings.stale_job_seconds, self.settings.max_attempts)
                job_id = self.db.claim_job(self.id, self.settings.max_attempts)
                if job_id:
                    self.process(job_id)
                    continue
            except Exception:
                log.exception("Worker loop error")
            time.sleep(POLL_SECONDS)

    def run_job(self, job_id: str) -> None:
        """Do one job's waiting work and return, for hosts without a permanent worker."""
        deadline = time.time() + self.settings.run_seconds
        self.db.requeue_stale(self.settings.stale_job_seconds, self.settings.max_attempts)
        ran = False
        try:
            while self.db.claim_job(self.id, self.settings.max_attempts, job_id):
                ran = True
                self.process(job_id)
                job = self.db.get_job(job_id)
                if job is None or job["status"] != JobStatus.QUEUED:
                    break
                wait = max(0.0, job["available_at"] - time.time())
                if time.time() + wait > deadline:
                    return  # the next request continues from the checkpoint
                time.sleep(wait)
            if ran:
                self.db.update_job(job_id, worker_id=self.id, heartbeat=0)
            if self.db.claim_preview(job_id, self.id, self.settings.stale_job_seconds):
                ran = True
                with self._heartbeat(job_id):
                    self._build_preview(job_id, deadline)
        finally:
            if ran:
                storage.remove_local(storage.job_dir(job_id))

    def process(self, job_id: str) -> None:
        try:
            with self._heartbeat(job_id):
                self._transcribe(job_id)
        except JobCancelled:
            log.info("Job %s cancelled", job_id)
        except Exception as error:
            self._fail(job_id, error)
        finally:
            # Release ownership so a pending delete can complete.
            if self.db.get_job(job_id) is None:
                self.db.update_job(job_id, status=JobStatus.FAILED)
                self.jobs.sweep_deleted()

    @contextmanager
    def _heartbeat(self, job_id: str) -> Iterator[None]:
        """Tell others that this job is being worked on, until the block ends."""
        stop = threading.Event()

        def beat() -> None:
            while not stop.wait(HEARTBEAT_SECONDS):
                try:
                    self.db.heartbeat(job_id, self.id)
                except Exception:
                    log.exception("Heartbeat failed")

        thread = threading.Thread(target=beat, daemon=True)
        thread.start()
        try:
            yield
        finally:
            stop.set()
            thread.join()

    def _update(self, job_id: str, **fields: Any) -> None:
        """Save progress, and stop if the job was deleted or taken over."""
        if not self.db.update_job(job_id, worker_id=self.id, **fields):
            raise JobCancelled

    def _transcribe(self, job_id: str) -> None:
        job = self.db.get_job(job_id)
        if job is None:
            raise JobCancelled
        folder = storage.job_dir(job_id)
        audio = folder / storage.AUDIO_NAME

        # 1. Audio. A leftover file means an earlier attempt already got this far.
        duration = audio_duration(audio) if audio.exists() else 0.0
        if not duration:
            expected = job["duration"]

            def extracting(seconds: float) -> None:
                share = min(1.0, seconds / expected) if expected else 0.0
                self._update(job_id, progress=share * EXTRACT_END)

            duration = extract_audio(
                storage.fetch(job_id, job["source_name"]),
                audio,
                self.settings.max_duration_seconds,
                extracting,
            )
            warning = None
            if expected and duration < expected * 0.9 - 1:
                warning = "Part of this file is damaged, so the end may be missing."
            self._update(job_id, duration=duration, warning=warning)

        # 2. Language.
        self._update(job_id, status=JobStatus.DETECTING_LANGUAGE,
                     progress=max(job["progress"], EXTRACT_END))  # fmt: skip
        engine = get_engine()
        resuming = job["resume_offset"] > 0
        if resuming or job["forced_language"]:
            language = job["language"] if resuming else job["forced_language"]
            multilingual = bool(job["multilingual"])
            self._update(job_id, model=engine.name, language=language)
        else:
            detected = detect_language(engine, audio, duration)
            language, multilingual = detected.code, detected.multilingual
            self._update(
                job_id,
                model=engine.name,
                language=language,
                language_confidence=detected.confidence,
                language_candidates=detected.candidates,
                multilingual=int(multilingual),
            )

        # 3. Speech to text, one bounded chunk at a time. Each finished chunk is a checkpoint.
        position = float(job["resume_offset"])
        self.db.delete_segments_from(job_id, position)
        existing = self.db.get_segments(job_id)
        next_id = existing[-1]["id"] + 1 if existing else 0
        self._update(job_id, status=JobStatus.TRANSCRIBING, processed_seconds=position,
                     progress=self._progress(position, duration))  # fmt: skip
        while duration - position > 0.05:
            samples = read_audio(audio, position, self.settings.chunk_seconds)
            if not len(samples):
                break
            if position + len(samples) / 16_000 < duration - 1:
                samples = samples[: quietest_cut(samples)]
            length = len(samples) / 16_000
            for segment in engine.transcribe(samples, language, multilingual):
                if language is None and segment.language:
                    language = segment.language
                    self._update(job_id, language=language)
                text = segment.text.strip()
                start = position + max(0.0, min(segment.start, length - 0.01))
                end = position + max(0.0, min(segment.end, length))
                if text:
                    self.db.add_segment(job_id, next_id, start, max(start, end), text)
                    next_id += 1
                self._update(job_id, processed_seconds=end, progress=self._progress(end, duration))
            position += length
            self._update(job_id, resume_offset=position, processed_seconds=min(position, duration),
                         progress=self._progress(position, duration))  # fmt: skip

        # 4. Finish. The working audio is no longer needed; the source stays for playback.
        self._update(job_id, status=JobStatus.FINALIZING, progress=TRANSCRIBE_END)
        storage.remove_file(audio)
        if next_id == 0:
            self._update(job_id, language=None, language_confidence=None, language_candidates=[])
        self._update(job_id, status=JobStatus.COMPLETED, progress=1, processed_seconds=duration,
                     completed_at=time.time(), detail=None)  # fmt: skip
        log.info("Job %s completed: %d segments", job_id, next_id)

    @staticmethod
    def _progress(position: float, duration: float) -> float:
        return DETECT_END + (TRANSCRIBE_END - DETECT_END) * min(1.0, position / duration)

    def _fail(self, job_id: str, error: Exception) -> None:
        job = self.db.get_job(job_id)
        if job is None:
            return
        permanent = isinstance(error, MediaError)
        if permanent:
            log.warning("Job %s rejected: %s", job_id, error)
        else:
            log.error("Job %s attempt %d failed", job_id, job["attempts"], exc_info=error)
        if not permanent and job["attempts"] < self.settings.max_attempts:
            delay = self.settings.retry_backoff_seconds * 2 ** (job["attempts"] - 1)
            self.db.update_job(
                job_id, worker_id=self.id, status=JobStatus.QUEUED, available_at=time.time() + delay,
                detail=f"Retrying (attempt {job['attempts'] + 1} of {self.settings.max_attempts})",
            )  # fmt: skip
            return
        # Internal errors go to the log; users get a message without server details.
        message = error.message if isinstance(error, AppError) else (
            "Something went wrong during transcription. Try again."
        )  # fmt: skip
        self.db.update_job(job_id, worker_id=self.id, status=JobStatus.FAILED, error=message)

    def _preview_loop(self) -> None:
        while True:
            try:
                for job_id in self.db.pending_previews():
                    self._build_preview(job_id)
            except Exception:
                log.exception("Preview loop error")
            time.sleep(2)

    def _build_preview(self, job_id: str, deadline: float = float("inf")) -> None:
        job = self.db.get_job(job_id)
        if job is None:
            return
        status = "converted"
        try:
            source = storage.fetch(job_id, job["source_name"])
            create_preview(source, source.with_name(storage.PREVIEW_NAME), deadline)
            storage.publish(job_id, storage.PREVIEW_NAME)
        except (AppError, OSError) as error:
            log.warning("No preview for %s: %s", job_id, error)
            status = "unavailable"
        self.db.update_job(job_id, preview_status=status)


def _lower_priority() -> None:
    """Keep the API and the rest of the machine responsive while the CPU is busy."""
    if sys.platform == "win32":
        import ctypes

        kernel = ctypes.windll.kernel32
        kernel.GetCurrentProcess.restype = ctypes.c_void_p
        kernel.SetPriorityClass(ctypes.c_void_p(kernel.GetCurrentProcess()), 0x4000)
    else:
        os.nice(5)


def _exit_with_parent() -> None:
    """The API holds our stdin open; end of file means it has gone."""
    sys.stdin.read()
    os._exit(0)


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    ensure_ffmpeg()
    if "--child" in sys.argv:
        threading.Thread(target=_exit_with_parent, daemon=True).start()
    _lower_priority()
    try:
        Worker().run_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
