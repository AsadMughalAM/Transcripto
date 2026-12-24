"""Jobs and transcripts in SQLite or Postgres. Doubles as the queue shared by API and workers.

Queries stick to SQL that both understand.
"""

import json
import sqlite3
import time
from collections.abc import Iterable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

from .schemas import ACTIVE_STATUSES, JobStatus

SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    filename TEXT NOT NULL,
    source_name TEXT NOT NULL,
    media_type TEXT NOT NULL,
    format TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    duration DOUBLE PRECISION,
    status TEXT NOT NULL,
    progress DOUBLE PRECISION NOT NULL DEFAULT 0,
    processed_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
    resume_offset DOUBLE PRECISION NOT NULL DEFAULT 0,
    detail TEXT, error TEXT, warning TEXT,
    language TEXT, language_confidence DOUBLE PRECISION,
    language_candidates TEXT NOT NULL DEFAULT '[]',
    multilingual INTEGER NOT NULL DEFAULT 0,
    forced_language TEXT,
    model TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    available_at DOUBLE PRECISION NOT NULL DEFAULT 0,
    heartbeat DOUBLE PRECISION,
    worker_id TEXT,
    delete_requested INTEGER NOT NULL DEFAULT 0,
    media_available INTEGER NOT NULL DEFAULT 1,
    preview_status TEXT NOT NULL DEFAULT 'ready',
    created_at DOUBLE PRECISION NOT NULL,
    completed_at DOUBLE PRECISION
);
CREATE INDEX IF NOT EXISTS jobs_queue ON jobs(status, available_at);
CREATE TABLE IF NOT EXISTS segments (
    job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    id INTEGER NOT NULL,
    start DOUBLE PRECISION NOT NULL, "end" DOUBLE PRECISION NOT NULL,
    text TEXT NOT NULL,
    edited INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (job_id, id)
);
"""


class _Postgres:
    """Lets the queries below use SQLite's placeholder on Postgres."""

    def __init__(self, conn: Any):
        self._conn = conn

    def execute(self, sql: str, args: Iterable[Any] = ()) -> Any:
        return self._conn.execute(sql.replace("?", "%s"), tuple(args))


def _postgres_pool(url: str) -> Any:
    from psycopg.rows import dict_row
    from psycopg_pool import ConnectionPool

    return ConnectionPool(
        url,
        min_size=0,
        max_size=5,
        max_idle=60,
        open=True,
        check=ConnectionPool.check_connection,  # hosts pause between requests and drop connections
        # Connection poolers such as Neon's don't support prepared statements.
        kwargs={"autocommit": True, "row_factory": dict_row, "prepare_threshold": None},
    )


_ACTIVE = ",".join(f"'{s.value}'" for s in ACTIVE_STATUSES)


class Database:
    def __init__(self, path: Path, url: str = ""):
        self.path = path
        self._pool = _postgres_pool(url) if url else None
        with self.connect() as conn:
            if not self._pool:
                conn.execute("PRAGMA journal_mode=WAL")
            for statement in SCHEMA.split(";"):
                if statement.strip():
                    conn.execute(statement)

    @contextmanager
    def connect(self) -> Iterator[Any]:
        """A connection where every statement commits by itself."""
        if self._pool:
            with self._pool.connection() as conn:
                yield _Postgres(conn)
            return
        conn = sqlite3.connect(self.path, timeout=30, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA synchronous=NORMAL")
        try:
            yield conn
        finally:
            conn.close()

    @contextmanager
    def transaction(self) -> Iterator[Any]:
        with self.connect() as conn:
            conn.execute("BEGIN" if self._pool else "BEGIN IMMEDIATE")
            try:
                yield conn
            except BaseException:
                conn.execute("ROLLBACK")
                raise
            conn.execute("COMMIT")

    def close(self) -> None:
        if self._pool:
            self._pool.close()

    # --- jobs ---------------------------------------------------------------
    def insert_job(self, **fields: Any) -> None:
        cols = ",".join(fields)
        with self.connect() as conn:
            conn.execute(
                f"INSERT INTO jobs ({cols}) VALUES ({','.join('?' * len(fields))})",
                tuple(fields.values()),
            )

    def get_job(self, job_id: str) -> dict[str, Any] | None:
        with self.connect() as conn:
            row = conn.execute(
                "SELECT j.*, (SELECT COUNT(*) FROM segments s WHERE s.job_id=j.id) AS segment_count"
                " FROM jobs j WHERE j.id=? AND j.delete_requested=0",
                (job_id,),
            ).fetchone()
        if row is None:
            return None
        job = dict(row)
        job["language_candidates"] = json.loads(job["language_candidates"])
        return job

    def update_job(self, job_id: str, *, worker_id: str | None = None, **fields: Any) -> bool:
        """Update a job. With worker_id, only if that worker still owns the job."""
        if "language_candidates" in fields:
            fields["language_candidates"] = json.dumps(fields["language_candidates"])
        fields = {k: v.value if isinstance(v, JobStatus) else v for k, v in fields.items()}
        sql = f"UPDATE jobs SET {','.join(f'{k}=?' for k in fields)} WHERE id=?"
        args = [*fields.values(), job_id]
        if worker_id is not None:
            sql += " AND worker_id=? AND delete_requested=0"
            args.append(worker_id)
        with self.connect() as conn:
            return conn.execute(sql, args).rowcount > 0

    def pending_count(self) -> int:
        with self.connect() as conn:
            return conn.execute(
                f"SELECT COUNT(*) AS n FROM jobs WHERE status IN ('queued',{_ACTIVE})"
            ).fetchone()["n"]

    def claim_job(self, worker_id: str, max_attempts: int, job_id: str | None = None) -> str | None:
        """Atomically hand a runnable job to a worker: the oldest one, or the one asked for."""
        now = time.time()
        runnable = "status='queued' AND available_at<=? AND delete_requested=0 AND attempts<?"
        args: list[Any] = [now, max_attempts]
        if job_id is not None:
            runnable += " AND id=?"
            args.append(job_id)
        with self.connect() as conn:
            row = conn.execute(
                "UPDATE jobs SET status=CASE media_type WHEN 'video' THEN 'extracting_audio'"
                " ELSE 'detecting_language' END, worker_id=?, heartbeat=?, attempts=attempts+1,"
                " detail=NULL, error=NULL"
                f" WHERE id=(SELECT id FROM jobs WHERE {runnable} ORDER BY created_at LIMIT 1)"
                # Checked again on the row itself, in case another worker took it in between.
                " AND status='queued' RETURNING id",
                (worker_id, now, *args),
            ).fetchone()
        return row["id"] if row else None

    def claim_preview(self, job_id: str, worker_id: str, stale_seconds: float) -> bool:
        now = time.time()
        with self.connect() as conn:
            return (
                conn.execute(
                    "UPDATE jobs SET worker_id=?, heartbeat=? WHERE id=? AND preview_status='pending'"
                    " AND media_available=1 AND delete_requested=0"
                    " AND status IN ('completed','failed') AND (worker_id IS NULL OR heartbeat<?)",
                    (worker_id, now, job_id, now - stale_seconds),
                ).rowcount
                > 0
            )

    def heartbeat(self, job_id: str, worker_id: str) -> bool:
        return self.update_job(job_id, worker_id=worker_id, heartbeat=time.time())

    def requeue_stale(self, stale_seconds: float, max_attempts: int) -> None:
        """Recover jobs whose worker crashed or was killed."""
        cutoff = time.time() - stale_seconds
        where = f"status IN ({_ACTIVE}) AND heartbeat<?"
        with self.transaction() as conn:
            conn.execute(
                "UPDATE jobs SET status='failed', worker_id=NULL, error=? "
                f"WHERE {where} AND attempts>=?",
                ("Processing stopped unexpectedly several times.", cutoff, max_attempts),
            )
            conn.execute(
                "UPDATE jobs SET status='queued', worker_id=NULL, available_at=0,"
                f" detail='Resuming after an interruption' WHERE {where}",
                (cutoff,),
            )

    def request_delete(self, job_id: str) -> bool:
        with self.connect() as conn:
            return (
                conn.execute(
                    "UPDATE jobs SET delete_requested=1 WHERE id=? AND delete_requested=0",
                    (job_id,),
                ).rowcount
                > 0
            )

    def deletable_jobs(self, stale_seconds: float, created_before: float) -> list[str]:
        """Jobs to remove now: deletion requested and no live worker, or past retention."""
        with self.connect() as conn:
            rows = conn.execute(
                f"SELECT id FROM jobs WHERE (status NOT IN ({_ACTIVE}) OR heartbeat<?)"
                " AND (delete_requested=1 OR (created_at<? AND status IN ('completed','failed')))",
                (time.time() - stale_seconds, created_before),
            ).fetchall()
        return [r["id"] for r in rows]

    def delete_job(self, job_id: str) -> None:
        with self.connect() as conn:
            conn.execute("DELETE FROM jobs WHERE id=?", (job_id,))

    def expired_media_jobs(self, created_before: float) -> list[str]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT id FROM jobs WHERE media_available=1 AND created_at<?"
                " AND status IN ('completed','failed')",
                (created_before,),
            ).fetchall()
        return [r["id"] for r in rows]

    def pending_previews(self) -> list[str]:
        with self.connect() as conn:
            rows = conn.execute(
                "SELECT id FROM jobs WHERE preview_status='pending' AND media_available=1"
                " AND delete_requested=0 AND status IN ('completed','failed') ORDER BY created_at"
            ).fetchall()
        return [r["id"] for r in rows]

    def job_ids(self) -> set[str]:
        with self.connect() as conn:
            return {r["id"] for r in conn.execute("SELECT id FROM jobs")}

    # --- segments -----------------------------------------------------------
    def get_segments(self, job_id: str, after: int = -1) -> list[dict[str, Any]]:
        with self.connect() as conn:
            rows = conn.execute(
                'SELECT id,start,"end",text,edited FROM segments WHERE job_id=? AND id>? ORDER BY id',
                (job_id, after),
            ).fetchall()
        return [dict(r) for r in rows]

    def add_segment(self, job_id: str, seg_id: int, start: float, end: float, text: str) -> None:
        with self.connect() as conn:
            conn.execute(
                'INSERT INTO segments (job_id,id,start,"end",text) VALUES (?,?,?,?,?)',
                (job_id, seg_id, start, end, text),
            )

    def delete_segments_from(self, job_id: str, start: float) -> None:
        with self.connect() as conn:
            conn.execute("DELETE FROM segments WHERE job_id=? AND start>=?", (job_id, start))

    def edit_segments(self, job_id: str, edits: Iterable[tuple[int, str]]) -> int:
        with self.transaction() as conn:
            return sum(
                conn.execute(
                    "UPDATE segments SET text=?, edited=1 WHERE job_id=? AND id=? AND text<>?",
                    (text, job_id, seg_id, text),
                ).rowcount
                for seg_id, text in edits
            )
