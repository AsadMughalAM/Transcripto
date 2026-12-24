from typing import Annotated, Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import FileResponse, RedirectResponse

from ..config import get_settings
from ..languages import LANGUAGES
from ..schemas import (
    ConfigOut,
    JobOut,
    LanguageInfo,
    RetryRequest,
    SegmentOut,
    TranscriptEdit,
    TranscriptOut,
)
from ..services import export_service, media_service, upload_service
from ..services.job_service import JobService
from ..worker import Worker

router = APIRouter(prefix="/api")


def job_service(request: Request) -> JobService:
    return request.app.state.jobs


Jobs = Annotated[JobService, Depends(job_service)]

_MEDIA_TYPES = {
    # MOV files with H.264 play in browsers when labelled as MP4.
    "mp4": "video/mp4", "mov": "video/mp4", "mp3": "audio/mpeg", "wav": "audio/wav",
    "m4a": "audio/mp4", "aac": "audio/aac", "flac": "audio/flac", "ogg": "audio/ogg",
}  # fmt: skip


@router.get("/health", tags=["system"])
def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/config", tags=["system"])
def config() -> ConfigOut:
    """Limits and supported formats, so the UI can validate before uploading."""
    settings = get_settings()
    hosted = settings.transcription_provider == "openai"
    return ConfigOut(
        direct_upload=settings.serverless,
        max_upload_bytes=settings.max_upload_bytes,
        max_duration_seconds=settings.max_duration_seconds,
        audio_extensions=list(media_service.AUDIO_EXTENSIONS),
        video_extensions=list(media_service.VIDEO_EXTENSIONS),
        media_retention_hours=settings.media_retention_hours,
        provider=settings.transcription_provider,
        model=settings.openai_model if hosted else settings.whisper_model,
        languages=[
            LanguageInfo(code=c, name=n)
            for c, n in sorted(LANGUAGES.items(), key=lambda item: item[1])
        ],
    )


@router.post(
    "/jobs",
    status_code=201,
    tags=["jobs"],
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/octet-stream": {"schema": {"type": "string", "format": "binary"}}},
        }
    },
)
async def create_job(
    request: Request, jobs: Jobs, filename: Annotated[str, Query(min_length=1, max_length=500)]
) -> JobOut:
    """Upload a file as the raw request body and queue it for transcription."""
    length = request.headers.get("content-length", "")
    job = await upload_service.receive_upload(
        jobs, filename, request.stream(), int(length) if length.isdigit() else None
    )
    return jobs.to_out(job)


@router.post("/jobs/{job_id}/import", status_code=201, tags=["jobs"])
def import_job(
    job_id: str, jobs: Jobs, filename: Annotated[str, Query(min_length=1, max_length=500)]
) -> JobOut:
    """Serverless hosts: queue a file that the browser uploaded straight to storage."""
    return jobs.to_out(upload_service.import_upload(jobs, job_id, filename))


@router.post("/jobs/{job_id}/run", tags=["jobs"])
def run_job(job_id: str, jobs: Jobs) -> JobOut:
    """Serverless hosts: do the job's waiting work and reply when done. Safe to call repeatedly."""
    if jobs.to_out(jobs.get(job_id)).needs_run:
        Worker(jobs.db).run_job(job_id)
    return jobs.to_out(jobs.get(job_id))


@router.get("/jobs/{job_id}", tags=["jobs"])
def get_job(job_id: str, jobs: Jobs) -> JobOut:
    return jobs.to_out(jobs.get(job_id))


@router.post("/jobs/{job_id}/retry", status_code=202, tags=["jobs"])
def retry_job(job_id: str, body: RetryRequest, jobs: Jobs) -> JobOut:
    """Run a finished job again, optionally with a fixed language. Replaces the transcript."""
    return jobs.to_out(jobs.retry(job_id, body.language))


@router.delete("/jobs/{job_id}", status_code=204, tags=["jobs"])
def delete_job(job_id: str, jobs: Jobs) -> Response:
    """Delete the job, its media and its transcript. Cancels it if it is running."""
    jobs.delete(job_id)
    return Response(status_code=204)


@router.get("/jobs/{job_id}/transcript", tags=["transcript"])
def get_transcript(job_id: str, jobs: Jobs, after: int = -1) -> TranscriptOut:
    """Segments so far. Pass the last id you have as `after` to fetch only new ones."""
    jobs.get(job_id)
    segments = jobs.db.get_segments(job_id, after)
    return TranscriptOut(
        segments=[SegmentOut(**s) for s in segments],
        paragraphs=[[s["id"] for s in p] for p in export_service.paragraphs(segments)],
    )


@router.patch("/jobs/{job_id}/transcript", status_code=204, tags=["transcript"])
def edit_transcript(job_id: str, body: TranscriptEdit, jobs: Jobs) -> Response:
    """Save edited segment text. Exports use the edited text."""
    jobs.edit(job_id, [(s.id, s.text) for s in body.segments])
    return Response(status_code=204)


@router.get("/jobs/{job_id}/export/{fmt}", tags=["transcript"])
def export_transcript(
    job_id: str, fmt: Literal["txt", "srt", "vtt", "json"], jobs: Jobs
) -> Response:
    job = jobs.get(job_id)
    content = export_service.export(fmt, job, jobs.db.get_segments(job_id))
    stem = job["filename"].rsplit(".", 1)[0] or "transcript"
    disposition = f"attachment; filename=\"transcript.{fmt}\"; filename*=UTF-8''{quote(stem, safe='')}.{fmt}"
    return Response(
        content.encode("utf-8"),
        media_type=f"{export_service.MIME_TYPES[fmt]}; charset=utf-8",
        headers={"Content-Disposition": disposition},
    )


@router.get("/jobs/{job_id}/media", tags=["jobs"])
def get_media(job_id: str, jobs: Jobs) -> Response:
    """The media for playback. Supports range requests, so seeking works."""
    path = jobs.media_path(job_id)
    if get_settings().serverless:
        # The frontend signs a link, so the file doesn't pass through a function.
        return RedirectResponse(f"/storage/{job_id}/{path.name}")
    extension = path.suffix.lstrip(".")
    fallback = f"{jobs.get(job_id)['media_type']}/webm"
    return FileResponse(path, media_type=_MEDIA_TYPES.get(extension, fallback))
