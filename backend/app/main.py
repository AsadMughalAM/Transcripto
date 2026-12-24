import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .api.routes import router
from .config import get_settings
from .db import Database
from .errors import AppError
from .services.job_service import JobService
from .services.media_service import ensure_ffmpeg
from .supervisor import WorkerSupervisor

log = logging.getLogger("transcripto.api")
SWEEP_SECONDS = 300


async def _sweep_forever(jobs: JobService) -> None:
    while True:
        try:
            await run_in_threadpool(jobs.sweep)
        except Exception:
            log.exception("Clean-up failed")
        await asyncio.sleep(SWEEP_SECONDS)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    settings = get_settings()
    ensure_ffmpeg()
    app.state.jobs = JobService(Database(settings.db_path, settings.database_url))
    sweeper = asyncio.create_task(_sweep_forever(app.state.jobs))
    supervisor = WorkerSupervisor() if settings.embedded_worker and not settings.serverless else None
    if supervisor:
        supervisor.start()
    yield
    sweeper.cancel()
    if supervisor:
        await run_in_threadpool(supervisor.stop)
    app.state.jobs.db.close()


app = FastAPI(
    title="Transcripto AI API",
    version="1.0.0",
    description="Upload audio or video and get a transcript in the language that was spoken.",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origin_list,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Content-Type"],
)
app.include_router(router)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


@app.exception_handler(AppError)
async def app_error(_: Request, error: AppError) -> JSONResponse:
    return JSONResponse(
        {"error": {"code": error.code, "message": error.message}}, status_code=error.status_code
    )
