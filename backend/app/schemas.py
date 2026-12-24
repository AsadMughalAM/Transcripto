from enum import Enum
from typing import Literal

from pydantic import BaseModel, Field


class JobStatus(str, Enum):
    QUEUED = "queued"
    EXTRACTING_AUDIO = "extracting_audio"
    DETECTING_LANGUAGE = "detecting_language"
    TRANSCRIBING = "transcribing"
    FINALIZING = "finalizing"
    COMPLETED = "completed"
    FAILED = "failed"


ACTIVE_STATUSES = (
    JobStatus.EXTRACTING_AUDIO,
    JobStatus.DETECTING_LANGUAGE,
    JobStatus.TRANSCRIBING,
    JobStatus.FINALIZING,
)


class LanguageInfo(BaseModel):
    code: str
    name: str
    confidence: float | None = None


class JobOut(BaseModel):
    id: str
    filename: str
    media_type: Literal["audio", "video"]
    format: str
    size_bytes: int
    duration: float | None
    status: JobStatus
    progress: float = Field(description="Overall progress, 0 to 1")
    processed_seconds: float
    detail: str | None = Field(description="Extra status text, such as a pending retry")
    error: str | None
    warning: str | None
    language: LanguageInfo | None
    language_candidates: list[LanguageInfo] = Field(
        description="Most likely languages; several confident entries can mean mixed speech"
    )
    multilingual: bool = Field(description="Several languages were confidently detected")
    language_forced: bool
    model: str | None
    attempts: int
    segment_count: int
    media_available: bool
    preview_status: Literal["ready", "pending", "unavailable"]
    needs_run: bool = Field(
        False, description="Serverless hosts only: POST /run to start or continue the work"
    )
    created_at: float
    completed_at: float | None


class SegmentOut(BaseModel):
    id: int
    start: float
    end: float
    text: str
    edited: bool


class TranscriptOut(BaseModel):
    segments: list[SegmentOut]
    paragraphs: list[list[int]] = Field(description="Segment ids grouped into paragraphs")


class SegmentEdit(BaseModel):
    id: int
    text: str = Field(max_length=10_000)


class TranscriptEdit(BaseModel):
    segments: list[SegmentEdit] = Field(min_length=1, max_length=5_000)


class RetryRequest(BaseModel):
    language: str | None = Field(None, description="Force a language code; omit to auto-detect")


class ConfigOut(BaseModel):
    direct_upload: bool = Field(description="Upload to storage first, then import the file")
    max_upload_bytes: int
    max_duration_seconds: int
    audio_extensions: list[str]
    video_extensions: list[str]
    media_retention_hours: float
    provider: str
    model: str
    languages: list[LanguageInfo]
