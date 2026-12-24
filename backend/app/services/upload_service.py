"""Streams an upload to disk while enforcing the size limit, then validates the content."""
import shutil
import uuid
from collections.abc import AsyncIterator
from pathlib import Path, PurePosixPath

from starlette.concurrency import run_in_threadpool

from ..config import get_settings
from ..errors import AppError, MediaError
from . import media_service, storage
from .job_service import JobService

FLUSH_BYTES = 1024 * 1024
MIN_FREE_BYTES = 1024 * 1024 * 1024


def clean_filename(raw: str) -> str:
    """Keep only a display name. It is stored in the database and never used as a path."""
    name = PurePosixPath(raw.replace("\\", "/")).name
    name = "".join(c for c in name if c.isprintable()).strip()
    return name[-200:]


def validate_extension(filename: str) -> str:
    extension = Path(filename).suffix.lower().lstrip(".")
    if extension not in media_service.ALLOWED_EXTENSIONS:
        raise AppError(
            f"{'.' + extension if extension else 'Files without an extension'} can't be"
            " transcribed. Upload an audio or video file.",
            code="unsupported_type",
            status_code=415,
        )
    return extension


async def receive_upload(
    jobs: JobService, raw_filename: str, stream: AsyncIterator[bytes], content_length: int | None
) -> dict:
    settings = get_settings()
    filename = clean_filename(raw_filename)
    extension = validate_extension(filename)
    jobs.ensure_capacity()
    if content_length is not None and content_length > settings.max_upload_bytes:
        raise _too_large()
    free = shutil.disk_usage(settings.data_dir).free
    if free - (content_length or 0) < MIN_FREE_BYTES:
        raise AppError("The server is out of storage space.", code="no_space", status_code=507)

    job_id = uuid.uuid4().hex
    folder = storage.create_job_dir(job_id)
    source = folder / storage.source_name(extension)
    try:
        size = await _write(stream, source, settings.max_upload_bytes)
        if size == 0:
            raise MediaError("This file is empty.")
        if content_length is not None and size != content_length:
            raise AppError("The upload was interrupted. Try again.", code="incomplete_upload")
        info = await run_in_threadpool(_inspect, source)
        return jobs.create(job_id, filename, source.name, extension, size, info)
    except BaseException:  # includes the client disconnecting mid-upload
        storage.remove_job_dir(job_id)
        raise


def import_upload(jobs: JobService, job_id: str, raw_filename: str) -> dict:
    """Create a job from a file the browser has already put in Vercel Blob."""
    settings = get_settings()
    filename = clean_filename(raw_filename)
    extension = validate_extension(filename)
    if not settings.serverless or not storage.is_job_id(job_id):
        raise AppError("There is no such upload.", code="not_found", status_code=404)
    if jobs.db.get_job(job_id):
        return jobs.get(job_id)  # the reply to an earlier request got lost
    jobs.ensure_capacity()
    try:
        source = storage.fetch(job_id, storage.source_name(extension))
    except FileNotFoundError:
        raise AppError("The upload was interrupted. Try again.", code="incomplete_upload") from None
    size = source.stat().st_size
    try:
        if size > settings.max_upload_bytes:
            raise _too_large()
        if size == 0:
            raise MediaError("This file is empty.")
        return jobs.create(job_id, filename, source.name, extension, size, _inspect(source))
    except AppError:
        storage.remove_job_dir(job_id)
        raise


def _inspect(source: Path) -> media_service.MediaInfo:
    settings = get_settings()
    info = media_service.probe(source)
    if info.duration and info.duration > settings.max_duration_seconds:
        raise MediaError(
            f"This file is longer than the {settings.max_duration_minutes} minute limit.",
            code="too_long",
        )
    return info


async def _write(stream: AsyncIterator[bytes], target: Path, limit: int) -> int:
    size = 0
    buffer = bytearray()
    with open(target, "xb") as file:
        async for chunk in stream:
            size += len(chunk)
            if size > limit:
                raise _too_large()
            buffer += chunk
            if len(buffer) >= FLUSH_BYTES:
                await run_in_threadpool(file.write, bytes(buffer))
                buffer.clear()
        file.write(buffer)
    return size


def _too_large() -> AppError:
    limit = get_settings().max_upload_mb
    return AppError(
        f"This file is larger than the {limit} MB limit.", code="too_large", status_code=413
    )
