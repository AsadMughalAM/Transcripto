"""Application settings, read from the environment or backend/.env."""
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    # API
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    data_dir: Path = BACKEND_DIR / "data"
    database_url: str = ""  # Postgres; empty uses SQLite in data_dir
    # Keep media in Vercel Blob, and run each job inside the request that asks for it. For hosts
    # that keep neither files nor processes between requests.
    serverless: bool = False
    run_seconds: int = Field(240, ge=30)  # start nothing new in a request after this long

    # Limits
    max_upload_mb: int = Field(50, gt=0)
    max_duration_minutes: int = Field(240, gt=0)
    max_pending_jobs: int = Field(50, gt=0)

    # Transcription
    transcription_provider: Literal["faster-whisper", "openai"] = "faster-whisper"
    whisper_model: str = "large-v3-turbo"
    whisper_device: Literal["auto", "cpu", "cuda"] = "auto"
    whisper_compute_type: str = "default"  # "default" = int8 on CPU, float16 on GPU
    whisper_cpu_threads: int = Field(0, ge=0)  # 0 = library default
    whisper_beam_size: int = Field(5, ge=1, le=10)
    chunk_seconds: int = Field(300, ge=60, le=600)
    openai_api_key: str = ""
    # Any service with OpenAI's transcription API, such as Groq.
    openai_base_url: str = "https://api.openai.com/v1"
    openai_model: str = "whisper-1"
    preferred_languages: str = "ur"  # script to use when unsure between sound-alikes

    # Jobs
    embedded_worker: bool = True
    max_attempts: int = Field(3, ge=1)
    retry_backoff_seconds: float = 5
    stale_job_seconds: int = Field(60, ge=15)

    # Retention
    media_retention_hours: float = Field(24, gt=0)
    transcript_retention_days: float = Field(30, gt=0)

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def max_duration_seconds(self) -> int:
        return self.max_duration_minutes * 60

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def preferred_language_list(self) -> list[str]:
        return [c.strip() for c in self.preferred_languages.split(",") if c.strip()]

    @property
    def jobs_dir(self) -> Path:
        return self.data_dir / "jobs"

    @property
    def db_path(self) -> Path:
        return self.data_dir / "transcripto.db"


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.data_dir = settings.data_dir.resolve()
    settings.jobs_dir.mkdir(parents=True, exist_ok=True)
    return settings
