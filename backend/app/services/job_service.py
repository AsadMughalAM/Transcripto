"""Job lifecycle as seen by the API: create, read, edit, retry, delete, clean up."""
import logging
import time
from pathlib import Path
from typing import Any

from ..config import get_settings
from ..db import Database
from ..errors import AppError
from ..languages import LANGUAGES, language_name
from ..schemas import JobOut, JobStatus, LanguageInfo
from . import storage
from .media_service import MediaInfo

log = logging.getLogger(__name__)
_FINISHED = (JobStatus.COMPLETED, JobStatus.FAILED)


class JobService:
    def __init__(self, db: Database):
        self.db = db

    def ensure_capacity(self) -> None:
        if self.db.pending_count() >= get_settings().max_pending_jobs:
            raise AppError(
                "The queue is full. Try again in a few minutes.", code="busy", status_code=503
            )

    def create(
        self, job_id: str, filename: str, source_name: str, fmt: str, size: int, info: MediaInfo
    ) -> dict[str, Any]:
        self.db.insert_job(
            id=job_id,
            filename=filename,
            source_name=source_name,
            media_type=info.media_type,
            format=fmt,
            size_bytes=size,
            duration=info.duration,
            status=JobStatus.QUEUED.value,
            preview_status="ready" if info.browser_playable else "pending",
            created_at=time.time(),
        )
        return self.get(job_id)

    def get(self, job_id: str) -> dict[str, Any]:
        job = self.db.get_job(job_id) if storage.is_job_id(job_id) else None
        if job is None:
            raise AppError("This transcript doesn't exist.", code="not_found", status_code=404)
        return job

    def retry(self, job_id: str, language: str | None) -> dict[str, Any]:
        job = self.get(job_id)
        if language is not None and language not in LANGUAGES:
            raise AppError("That language isn't supported.", code="unsupported_language")
        if job["status"] not in _FINISHED:
            raise AppError("This file is still processing.", code="conflict", status_code=409)
        if not job["media_available"]:
            raise AppError(
                "The media file has been cleaned up. Upload it again.",
                code="media_expired",
                status_code=410,
            )
        self.ensure_capacity()
        # Continue from the checkpoint only when a failed run is repeated with the same settings.
        resume = job["status"] == JobStatus.FAILED and language == job["forced_language"]
        fields: dict[str, Any] = {} if resume else {
            "progress": 0, "processed_seconds": 0, "resume_offset": 0, "language": language,
            "language_confidence": None, "language_candidates": [], "multilingual": 0,
        }  # fmt: skip
        if not resume:
            self.db.delete_segments_from(job_id, 0)
        self.db.update_job(
            job_id, status=JobStatus.QUEUED, attempts=0, available_at=0, detail=None, error=None,
            warning=None, completed_at=None, forced_language=language, **fields,
        )  # fmt: skip
        return self.get(job_id)

    def edit(self, job_id: str, edits: list[tuple[int, str]]) -> None:
        if self.get(job_id)["status"] != JobStatus.COMPLETED:
            raise AppError(
                "You can edit once transcription finishes.", code="conflict", status_code=409
            )
        self.db.edit_segments(job_id, edits)

    def delete(self, job_id: str) -> None:
        self.get(job_id)
        self.db.request_delete(job_id)
        self.sweep_deleted()

    def media_path(self, job_id: str) -> Path:
        """The browser-playable file: the original, or its converted preview."""
        job = self.get(job_id)
        if job["preview_status"] not in ("ready", "converted"):
            raise AppError("The preview isn't ready.", code="not_ready", status_code=409)
        folder = storage.job_dir(job_id)
        path = folder / storage.PREVIEW_NAME
        if job["preview_status"] == "ready" and not path.exists():
            path = folder / job["source_name"]
        on_disk = path.exists() or get_settings().serverless
        if not job["media_available"] or not on_disk:
            raise AppError(
                "The media file has been cleaned up.", code="media_expired", status_code=410
            )
        return path

    # --- clean-up -----------------------------------------------------------
    def sweep_deleted(self) -> None:
        settings = get_settings()
        expired = time.time() - settings.transcript_retention_days * 86400
        for job_id in self.db.deletable_jobs(settings.stale_job_seconds, expired):
            if storage.remove_job_dir(job_id):
                self.db.delete_job(job_id)

    def sweep(self) -> None:
        """Remove deleted jobs, media past retention, and folders left by crashed uploads."""
        settings = get_settings()
        self.sweep_deleted()
        now = time.time()
        for job_id in self.db.expired_media_jobs(now - settings.media_retention_hours * 3600):
            if storage.remove_job_dir(job_id):
                self.db.update_job(job_id, media_available=0)
        known = self.db.job_ids()
        for folder in settings.jobs_dir.iterdir():
            # A day's grace: a folder without a row may be a large upload still in progress.
            if (
                storage.is_job_id(folder.name)
                and folder.name not in known
                and now - folder.stat().st_mtime > 86400
            ):
                storage.remove_job_dir(folder.name)

    # --- presentation -------------------------------------------------------
    @staticmethod
    def to_out(job: dict[str, Any]) -> JobOut:
        def info(code: str, confidence: float | None) -> LanguageInfo:
            return LanguageInfo(code=code, name=language_name(code), confidence=confidence)

        fields = {name: job[name] for name in JobOut.model_fields if name in job}
        fields["language"] = (
            info(job["language"], job["language_confidence"]) if job["language"] else None
        )
        fields["language_candidates"] = [
            info(c["code"], c["confidence"]) for c in job["language_candidates"]
        ]
        fields["language_forced"] = job["forced_language"] is not None
        if job["preview_status"] == "converted":
            fields["preview_status"] = "ready"
        if not job["media_available"]:
            fields["preview_status"] = "unavailable"
        fields["needs_run"] = _needs_run(job)
        return JobOut(**fields)


def _needs_run(job: dict[str, Any]) -> bool:
    """Whether work is waiting with nothing doing it. Always false when a worker process runs."""
    settings = get_settings()
    if not settings.serverless:
        return False
    now = time.time()
    abandoned = (job["heartbeat"] or 0) < now - settings.stale_job_seconds
    if job["status"] == JobStatus.QUEUED:
        return job["available_at"] <= now
    if job["status"] not in _FINISHED:
        return abandoned
    return (
        job["preview_status"] == "pending"
        and bool(job["media_available"])
        and (job["worker_id"] is None or abandoned)
    )
