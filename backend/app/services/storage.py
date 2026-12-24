"""Job folders on disk. Every path is built from a validated job id, never from user input.

On a serverless host the folders are only a working copy, and Vercel Blob holds the media.
"""

import os
import re
import shutil
import uuid
from pathlib import Path

from ..config import get_settings
from .media_service import ALLOWED_EXTENSIONS

_JOB_ID = re.compile(r"[0-9a-f]{32}")
AUDIO_NAME = "audio.wav"
PREVIEW_NAME = "preview.mp4"


def source_name(extension: str) -> str:
    # MOV files with H.264 play in browsers when labelled as MP4.
    return f"source.{'mp4' if extension == 'mov' else extension}"


def is_job_id(value: str) -> bool:
    return _JOB_ID.fullmatch(value) is not None


def job_dir(job_id: str) -> Path:
    if not is_job_id(job_id):
        raise ValueError("Invalid job id")
    return get_settings().jobs_dir / job_id


def create_job_dir(job_id: str) -> Path:
    path = job_dir(job_id)
    path.mkdir(mode=0o700)
    return path


def fetch(job_id: str, name: str) -> Path:
    """A job's file on local disk, downloaded first if this machine doesn't have it."""
    path = job_dir(job_id) / name
    settings = get_settings()
    if settings.serverless and not path.exists():
        from . import blob_store

        path.parent.mkdir(mode=0o700, exist_ok=True)
        partial = path.with_name(f"{uuid.uuid4().hex}.part")
        try:
            blob_store.download(f"{job_id}/{name}", partial, settings.max_upload_bytes)
            partial.replace(path)
        finally:
            partial.unlink(missing_ok=True)
    return path


def publish(job_id: str, name: str) -> None:
    """Make a file created here available to later requests."""
    if get_settings().serverless:
        from . import blob_store

        blob_store.upload(job_dir(job_id) / name, f"{job_id}/{name}")


def remove_job_dir(job_id: str) -> bool:
    """Delete a job's files. False if something still holds them open (Windows)."""
    path = job_dir(job_id)
    if get_settings().serverless:
        from . import blob_store

        # Naming every possible file avoids a listing, which the free plan counts.
        names = [PREVIEW_NAME, *(source_name(e) for e in ALLOWED_EXTENSIONS)]
        blob_store.delete([f"{job_id}/{name}" for name in names])
    return remove_local(path)


def remove_local(path: Path) -> bool:
    shutil.rmtree(path, ignore_errors=True)
    return not path.exists()


def remove_file(path: Path) -> None:
    try:
        os.unlink(path)
    except OSError:
        pass  # Missing, or still open on Windows: the cleanup sweep will retry.
